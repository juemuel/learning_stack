import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { AIGatewayError } from "../../src/modules/ai/ai-gateway.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import { GenerationJobStore } from "../../src/modules/generation/job-store.js";
import { GenerationService } from "../../src/modules/generation/generation-service.js";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import { GenerationBackedPrefetchScheduler, prefetchKey } from "../../src/modules/generation/version-prefetch.js";
import { FakeVersionGenerator, type VersionGenerationStrategy } from "../../src/modules/generation/version-generator.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

/** 可控生成器：默认 Fake 行为；可切失败/挂起（挂起直到 release）。 */
class ControllableGenerator implements VersionGenerationStrategy {
  mode: "fake" | "fail" | "hang" = "fake";
  calls = 0;
  private releaser: (() => void) | null = null;
  release(): void {
    this.releaser?.();
  }
  async generate(context: Parameters<FakeVersionGenerator["generate"]>[0]) {
    this.calls += 1;
    if (this.mode === "fail") throw new AIGatewayError("REQUEST_FAILED", "provider down");
    if (this.mode === "hang") await new Promise<void>((resolve) => { this.releaser = resolve; });
    return new FakeVersionGenerator().generate(context);
  }
}

async function waitUntil(condition: () => boolean | Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("waitUntil timeout");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function makeHarness(options: { generator?: VersionGenerationStrategy | null } = {}) {
  const root = await mkdtemp(join(tmpdir(), "prefetch-"));
  tempRoots.push(root);
  const syllabusStore = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const contractStore = new ContractStore(syllabusStore.syllabusRoot);
  const events = new EventLog(join(root, "authoring", "events.jsonl"));
  const jobs = new GenerationJobStore(join(root, "authoring", "jobs.jsonl"));
  const lock = new CourseLock();
  const versionStore = new VersionStore(join(root, "versions"), join(root, "quarantine"));
  const generator = options.generator === undefined ? new ControllableGenerator() : options.generator;

  const syllabusService = new SyllabusService({
    store: syllabusStore,
    contractStore,
    contractGenerator: new FakeContractGenerator(),
    generator: new FakeOutlineGenerator(),
    events,
    lock,
    quarantineRoot: join(root, "quarantine")
  });
  const generation = new GenerationService({
    syllabus: syllabusStore,
    contractStore,
    versions: versionStore,
    jobs,
    events,
    lock,
    generator,
    strategyName: options.generator === undefined ? "ctrl-v1" : "stub-v1"
  });

  const seeded = await syllabusService.generateContract({ seed: "我想学日语五十音和自我介绍" }, "seed-ck");
  const approved = await syllabusService.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, "seed-ca");
  await syllabusService.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, "seed-ok");
  await syllabusService.activate(seeded.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "seed-ak");
  const pointer = await syllabusStore.readCurrentPointer(seeded.courseId);

  const scheduler = new GenerationBackedPrefetchScheduler(generation);
  return {
    scheduler,
    generation,
    jobs,
    versions: versionStore,
    syllabus: syllabusService,
    courseId: seeded.courseId,
    syllabusRevisionId: pointer.syllabusRevisionId!,
    root
  };
}

const input = (h: Awaited<ReturnType<typeof makeHarness>>) => ({
  courseId: h.courseId,
  syllabusRevisionId: h.syllabusRevisionId,
  blueprintId: "v1",
  reason: "syllabus-activated" as const
});

async function waitForJobTerminal(h: Awaited<ReturnType<typeof makeHarness>>, jobId: string, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = await h.jobs.get(jobId);
    if (job !== null && ["succeeded", "failed", "recovery-required"].includes(job.status)) return job;
    if (Date.now() > deadline) throw new Error("waitForJobTerminal timeout");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("VersionPrefetchScheduler（Task 1：幂等预生成调度）", () => {
  it("激活预生成：创建一个持久化 Job（scheduled/queued）", async () => {
    const h = await makeHarness();
    const result = await h.scheduler.schedule(input(h));
    expect(result.outcome).toBe("scheduled");
    expect(result.status).toBe("queued");
    expect(result.reason).toBe("syllabus-activated");
    expect(result.jobId).toMatch(/^job-/);
    expect(await h.jobs.get(result.jobId!)).toMatchObject({ status: "queued" });
  });

  it("重复调度（含不同 reason）复用同一 Job，不创建第二个业务身份", async () => {
    const h = await makeHarness();
    const first = await h.scheduler.schedule(input(h));
    const second = await h.scheduler.schedule({ ...input(h), reason: "version-completed" });
    expect(second.outcome).toBe("existing-job");
    expect(second.jobId).toBe(first.jobId);
    expect(await h.jobs.listAll()).toHaveLength(1);
  });

  it("快照已存在 → existing-snapshot，不建 Job", async () => {
    const h = await makeHarness();
    const first = await h.scheduler.schedule(input(h));
    await waitForJobTerminal(h, first.jobId!);
    const again = await h.scheduler.schedule(input(h));
    expect(again.outcome).toBe("existing-snapshot");
    expect(again.snapshotId).toMatch(/^snap-/);
    expect(await h.jobs.listAll()).toHaveLength(1);
  });

  it("provider 未配置 → persist-then-fail：Job 先落盘，attempt 以 AI_UNAVAILABLE 失败收场", async () => {
    const h = await makeHarness({ generator: null });
    const result = await h.scheduler.schedule(input(h));
    expect(result.outcome).toBe("scheduled");
    expect(result.status).toBe("queued");
    const terminal = await waitForJobTerminal(h, result.jobId!);
    expect(terminal.status).toBe("failed");
    expect(terminal.attempts.at(-1)?.errorCode).toBe("AI_UNAVAILABLE");
  });

  it("HTTP trigger 的 fail-fast 不变：同配置下 POST 语义 503 且不建 Job", async () => {
    const h = await makeHarness({ generator: null });
    await expect(h.generation.trigger(h.courseId, "v1", "manual-key-1")).rejects.toMatchObject({
      status: 503,
      code: "AI_UNAVAILABLE"
    });
    expect(await h.jobs.listAll()).toHaveLength(0);
  });

  it("generationStatusForVersion：not-started / Job 态 / succeeded 三段", async () => {
    const h = await makeHarness();
    // not-started：无快照无 Job
    expect(await h.scheduler.generationStatusForVersion(h.courseId, h.syllabusRevisionId, "v1")).toMatchObject({ status: "not-started" });
    // Job 态
    const scheduled = await h.scheduler.schedule(input(h));
    expect(await h.scheduler.generationStatusForVersion(h.courseId, h.syllabusRevisionId, "v1")).toMatchObject({
      status: expect.stringMatching(/queued|running|succeeded/)
    });
    // succeeded + snapshotId
    await waitForJobTerminal(h, scheduled.jobId!);
    const done = await h.scheduler.generationStatusForVersion(h.courseId, h.syllabusRevisionId, "v1");
    expect(done.status).toBe("succeeded");
    expect(done.snapshotId).toMatch(/^snap-/);
  });

  it("失败 Job 的状态可见（jobId + errorCode），调度异常映射 failed", async () => {
    const h = await makeHarness();
    const ctrl = (h.generation.deps.generator as ControllableGenerator);
    ctrl.mode = "fail";
    const scheduled = await h.scheduler.schedule(input(h));
    const terminal = await waitForJobTerminal(h, scheduled.jobId!);
    expect(terminal.status).toBe("failed");
    const status = await h.scheduler.generationStatusForVersion(h.courseId, h.syllabusRevisionId, "v1");
    expect(status).toMatchObject({ status: "failed", jobId: scheduled.jobId, errorCode: "AI_UNAVAILABLE" });

    // 调度抛错（如版本不存在）→ outcome failed，不抛出
    const bad = await h.scheduler.schedule({ ...input(h), blueprintId: "v99" });
    expect(bad.outcome).toBe("failed");
    void vi;
  });
});

/**
 * 存量课程补偿（Task 5，design §6）：makeHarness 的 SyllabusService 未装配调度器，
 * 激活成功后首版本既无快照也无 Job——正是「预生成接线之前激活的存量课程」状态。
 */
describe("startupCompensation（Task 5：存量课程启动补偿扫描）", () => {
  it("存量课程（已激活、首版本无快照无 Job）→ 补建唯一 Job 且快照就位；再扫幂等、不覆盖快照", async () => {
    const h = await makeHarness();
    expect(await h.jobs.listAll()).toHaveLength(0);
    const warnings: string[] = [];

    const first = await h.scheduler.startupCompensation((message) => warnings.push(message));
    expect(first).toMatchObject({ scanned: 1, scheduled: 1, existingSnapshot: 0, existingJob: 0, skipped: 0, failed: 0 });
    expect(first.results[0]).toMatchObject({
      courseId: h.courseId,
      syllabusRevisionId: h.syllabusRevisionId,
      blueprintId: "v1",
      outcome: "scheduled",
      jobStatus: "queued"
    });
    const job = await waitForJobTerminal(h, first.results[0]!.jobId!);
    expect(job.status).toBe("succeeded");
    // 与激活时预生成同一稳定业务键：后续任何激活重放/手动入口都复用这一个 Job
    expect(job.attempts[0]?.key).toBe(prefetchKey(h.syllabusRevisionId, "v1"));

    const again = await h.scheduler.startupCompensation((message) => warnings.push(message));
    expect(again).toMatchObject({ scanned: 1, scheduled: 0, existingSnapshot: 1, existingJob: 0, failed: 0 });
    expect(await h.jobs.listAll()).toHaveLength(1);
    expect(warnings).toEqual([]);
  });

  it("同身份 Job 进行中 → 只保留（由 generation recovery 接管），不重复执行", async () => {
    const h = await makeHarness();
    const ctrl = h.generation.deps.generator as ControllableGenerator;
    ctrl.mode = "hang";
    const scheduled = await h.scheduler.schedule(input(h));
    await waitUntil(() => ctrl.calls === 1);

    const scan = await h.scheduler.startupCompensation();
    expect(scan).toMatchObject({ scanned: 1, scheduled: 0, existingJob: 1 });
    expect(scan.results[0]).toMatchObject({ outcome: "existing-job", jobId: scheduled.jobId, jobStatus: "running" });
    expect(await h.jobs.listAll()).toHaveLength(1);

    ctrl.release();
    expect((await waitForJobTerminal(h, scheduled.jobId!)).status).toBe("succeeded");
  });

  it("同身份 Job 已失败 → 只保留失败状态，不自动重试（无新 attempt、无新外呼）", async () => {
    const h = await makeHarness();
    const ctrl = h.generation.deps.generator as ControllableGenerator;
    ctrl.mode = "fail";
    const scheduled = await h.scheduler.schedule(input(h));
    const terminal = await waitForJobTerminal(h, scheduled.jobId!);
    expect(terminal.status).toBe("failed");

    const scan = await h.scheduler.startupCompensation();
    expect(scan).toMatchObject({ scanned: 1, scheduled: 0, existingJob: 1 });
    expect(scan.results[0]).toMatchObject({
      outcome: "existing-job",
      jobId: scheduled.jobId,
      jobStatus: "failed",
      errorCode: terminal.attempts.at(-1)?.errorCode
    });
    expect((await h.jobs.get(scheduled.jobId!))!.attempts).toHaveLength(terminal.attempts.length);
    expect(ctrl.calls).toBe(1);
    expect(await h.jobs.listAll()).toHaveLength(1);
  });

  it("未激活课程（仅有草稿）与 adaptive-activity 大纲不补调度", async () => {
    const h = await makeHarness();
    const draftOnly = await h.syllabus.generateOutline({ userBrief: "Learn compound interest" }, "draft-only");
    const adaptive = await h.syllabus.generateOutline({ userBrief: "Learn simple interest" }, "adaptive");
    await h.syllabus.activate(
      adaptive.courseId,
      { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0, runtimeMode: "adaptive-activity" },
      "adaptive-activate"
    );

    const scan = await h.scheduler.startupCompensation();
    expect(scan).toMatchObject({ scanned: 3, scheduled: 1, skipped: 2, existingSnapshot: 0, existingJob: 0, failed: 0 });
    expect(scan.results.find((result) => result.courseId === h.courseId)).toMatchObject({ outcome: "scheduled", blueprintId: "v1" });
    expect(scan.results.find((result) => result.courseId === draftOnly.courseId)).toMatchObject({
      outcome: "skipped",
      skippedBecause: "not-activated"
    });
    expect(scan.results.find((result) => result.courseId === adaptive.courseId)).toMatchObject({
      outcome: "skipped",
      skippedBecause: "runtime-mode"
    });
    expect(scan.results.find((result) => result.courseId === adaptive.courseId)!.blueprintId).toBeUndefined();
    const jobs = await h.jobs.listAll();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.courseId).toBe(h.courseId);
    expect((await waitForJobTerminal(h, jobs[0]!.jobId)).status).toBe("succeeded");
  });

  it("已激活但大纲包读不回来 → failed(REVISION_UNREADABLE) 记日志且不建 Job；修复后再扫可补调度", async () => {
    const h = await makeHarness();
    const store = h.generation.deps.syllabus;
    const pointer = await store.readCurrentPointer(h.courseId);
    const contentPath = join(h.root, "syllabus", h.courseId, `rev-${pointer.revisionNumber}`, "content.json");
    const original = await readFile(contentPath, "utf8");
    await writeFile(contentPath, `${original}\n{`);
    const warnings: string[] = [];

    const scan = await h.scheduler.startupCompensation((message) => warnings.push(message));
    expect(scan).toMatchObject({ scanned: 1, scheduled: 0, failed: 1 });
    expect(scan.results[0]).toMatchObject({ outcome: "failed", errorCode: "REVISION_UNREADABLE" });
    expect(await h.jobs.listAll()).toHaveLength(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(h.courseId);

    await writeFile(contentPath, original);
    expect((await h.scheduler.startupCompensation()).scheduled).toBe(1);
    expect(await h.jobs.listAll()).toHaveLength(1);
  });

  it("单门课程读取失败（current.json 损坏）只记日志，不阻塞其他课程的补偿", async () => {
    const h = await makeHarness();
    const draftOnly = await h.syllabus.generateOutline({ userBrief: "Learn compound interest" }, "draft-only");
    await writeFile(join(h.root, "syllabus", draftOnly.courseId, "current.json"), "{not json");
    const warnings: string[] = [];

    const scan = await h.scheduler.startupCompensation((message) => warnings.push(message));
    expect(scan).toMatchObject({ scanned: 2, scheduled: 1, failed: 1 });
    expect(scan.results.find((result) => result.courseId === draftOnly.courseId)).toMatchObject({
      outcome: "failed",
      errorCode: "COMPENSATION_ERROR"
    });
    expect(scan.results.find((result) => result.courseId === h.courseId)).toMatchObject({ outcome: "scheduled" });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(draftOnly.courseId);
    expect((await waitForJobTerminal(h, scan.results.find((result) => result.courseId === h.courseId)!.jobId!)).status).toBe("succeeded");
  });
});
