import { mkdtemp, rm } from "node:fs/promises";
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
import { GenerationBackedPrefetchScheduler } from "../../src/modules/generation/version-prefetch.js";
import { FakeVersionGenerator, type VersionGenerationStrategy } from "../../src/modules/generation/version-generator.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

/** 可控生成器：默认 Fake 行为；可切失败/挂起。 */
class ControllableGenerator implements VersionGenerationStrategy {
  mode: "fake" | "fail" = "fake";
  calls = 0;
  async generate(context: Parameters<FakeVersionGenerator["generate"]>[0]) {
    this.calls += 1;
    if (this.mode === "fail") throw new AIGatewayError("REQUEST_FAILED", "provider down");
    return new FakeVersionGenerator().generate(context);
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
