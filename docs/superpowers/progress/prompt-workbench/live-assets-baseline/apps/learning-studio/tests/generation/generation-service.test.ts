import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AIGatewayError } from "../../src/modules/ai/ai-gateway.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { QUALITY_GATE_VERSION } from "../../src/modules/generation/quality-gate.js";
import { GenerationJobStore } from "../../src/modules/generation/job-store.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import type { GeneratedVersionPayload, VersionGenerationStrategy, VersionGenerationContext } from "../../src/modules/generation/version-generator.js";
import { GenerationService } from "../../src/modules/generation/generation-service.js";
import type { LearningDesignReviewer } from "../../src/modules/syllabus/learning-design-quality-gate.js";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterEach(async () => {
  // maxRetries：与在途异步执行（fire-and-forget）的落盘竞态兜底
  await Promise.all(
    tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }))
  );
});

type DeferredPending = { resolve: (payload: GeneratedVersionPayload) => void; reject: (error: AIGatewayError) => void; context: VersionGenerationContext };

/** 可编程生成器 stub：手动控制每次 generate 的 resolve/reject，记录上下文。 */
function deferredGenerator(): VersionGenerationStrategy & {
  calls: VersionGenerationContext[];
  pending: number;
  settle: (overrides?: Partial<GeneratedVersionPayload>) => void;
  fail: (error: AIGatewayError) => void;
} {
  const calls: VersionGenerationContext[] = [];
  const queue: DeferredPending[] = [];
  const fake = new FakeVersionGenerator();
  return {
    calls,
    get pending() {
      return queue.length;
    },
    settle(overrides = {}) {
      const next = queue.shift()!;
      void fake.generate(next.context).then((base) => next.resolve({ ...base, ...overrides }));
    },
    fail(error) {
      queue.shift()!.reject(error);
    },
    async generate(context) {
      calls.push(context);
      return new Promise<GeneratedVersionPayload>((resolve, reject) => {
        queue.push({ resolve, reject, context });
      });
    }
  };
}

class SucceedSecondGenerator implements VersionGenerationStrategy {
  private count = 0;
  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    this.count += 1;
    if (this.count === 1) throw new AIGatewayError("REQUEST_FAILED", "首轮失败");
    return new FakeVersionGenerator().generate(context);
  }
}

interface Harness {
  service: GenerationService;
  syllabusService: SyllabusService;
  syllabusStore: SyllabusStore;
  contractStore: ContractStore;
  versionStore: VersionStore;
  jobs: GenerationJobStore;
  events: EventLog;
  courseId: string;
  syllabusRevisionId: string;
  contractRevisionId: string;
  root: string;
}

async function makeHarness(options: { generator?: VersionGenerationStrategy | null; reviewer?: LearningDesignReviewer | null } = {}): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "gen-svc-"));
  tempRoots.push(root);
  const syllabusStore = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const versionStore = new VersionStore(join(root, "versions"), join(root, "quarantine"));
  const events = new EventLog(join(root, "authoring", "events.jsonl"));
  const jobs = new GenerationJobStore(join(root, "authoring", "jobs.jsonl"));
  const lock = new CourseLock();
  const contractStore = new ContractStore(syllabusStore.syllabusRoot);
  const syllabusService = new SyllabusService({
    store: syllabusStore,
    contractStore,
    contractGenerator: new FakeContractGenerator(),
    generator: new FakeOutlineGenerator(),
    events,
    lock,
    quarantineRoot: join(root, "quarantine")
  });
  const service = new GenerationService({
    syllabus: syllabusStore,
    contractStore,
    versions: versionStore,
    jobs,
    events,
    lock,
    generator: options.generator === undefined ? new FakeVersionGenerator() : options.generator,
    strategyName: options.generator === undefined ? "fake-v1" : "stub-v1",
    reviewer: options.reviewer
  });
  // Task 5：种子走完整契约流——Version 生成必须绑定已批准 Contract（spec §11.5）
  const seeded = await syllabusService.generateContract({ seed: "我想学日语五十音和自我介绍" }, "seed-gk");
  const approved = await syllabusService.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, "seed-ck");
  const outlined = await syllabusService.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, "seed-ok");
  const activated = await syllabusService.activate(seeded.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "seed-ak");
  return {
    service,
    syllabusService,
    syllabusStore,
    contractStore,
    versionStore,
    jobs,
    events,
    courseId: activated.courseId,
    syllabusRevisionId: activated.overview.expectedCurrentSyllabusRevisionId!,
    contractRevisionId: approved.contractRevisionId,
    root
  };
}

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("waitFor timeout");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function jobStatus(h: Harness, jobId: string) {
  return (await h.jobs.get(jobId))?.status;
}

async function readEventLog(h: Harness): Promise<string> {
  return readFile(join(h.root, "authoring", "events.jsonl"), "utf8");
}

describe("GenerationService.trigger（spec §6.1/§9.5）", () => {
  it("主链：trigger → queued 落盘 → 异步执行 → succeeded + 快照落盘（manifest 绑定成功 attempt + 质量门证据）+ EventLog completed", async () => {
    const h = await makeHarness();
    const result = await h.service.trigger(h.courseId, "v1", "gen-key-1");
    expect(result.outcome).toBe("job");
    if (result.outcome !== "job") return;
    expect(result.job.status).toBe("queued");
    expect(result.job.attempts[0]).toMatchObject({ attemptNo: 1, key: "gen-key-1" });

    await waitFor(async () => (await jobStatus(h, result.job.jobId)) === "succeeded");
    const job = (await h.jobs.get(result.job.jobId))!;
    expect(job.snapshotId).toMatch(/^snap-[0-9a-f]{16}$/);

    const snap = await h.versionStore.readSnapshot(h.courseId, h.syllabusRevisionId, "v1", job.snapshotId!);
    expect(snap).not.toBeNull();
    expect(snap!.manifest.attempt).toMatchObject({ attemptNo: 1, key: "gen-key-1" });
    expect(snap!.manifest.metadata.validation).toMatchObject({ status: "valid", gateVersion: QUALITY_GATE_VERSION });
    expect(snap!.manifest.metadata.generatorStrategy).toBe("fake-v1");
    expect(snap!.manifest.metadata.summaryForNextVersion).not.toBe("");
    expect(snap!.content.activities.length).toBeGreaterThan(0);

    const eventLog = await readEventLog(h);
    expect(eventLog).toContain('"action":"version-generate"');
    expect(eventLog).toContain('"phase":"completed"');
  });

  it("legacy rev-N（无 learningDesign）→ context.learningDesign 为归一化契约（等价负载规则）", async () => {
    const deferred = deferredGenerator();
    const h = await makeHarness({ generator: deferred });
    // 把 rev-1 content.json 改写为 legacy 形态（模拟历史包；读取边界负责归一化）
    const pointer = await h.syllabusStore.readCurrentPointer(h.courseId);
    const revDir = join(h.root, "syllabus", h.courseId, `rev-${pointer.revisionNumber}`);
    const legacy = {
      description: "d",
      userBrief: "我想学日语五十音和自我介绍",
      teachingNorms: {
        languageStyle: "简体中文",
        perInteractionLoad: { maxNewVocabulary: 2, maxGrammarPoints: 1 },
        interactionRules: [],
        requiredContentSections: ["概念讲解"]
      },
      versionBlueprints: [
        { id: "v1", title: "t", introduction: "i", learningGoal: "g", scope: "s", estimatedStudyTime: "t", boundaries: { professional: [], safety: [], copyright: [] } }
      ],
      // 已迁移历史课程：旧形态 teachingNorms + 已批准 Contract 绑定共存（Task 5 起生成必须绑定）
      contractRevisionId: h.contractRevisionId
    };
    const { writeFile: writeFixture } = await import("node:fs/promises");
    await writeFixture(join(revDir, "content.json"), JSON.stringify(legacy, null, 2));

    const result = await h.service.trigger(h.courseId, "v1", "gen-legacy-1");
    if (result.outcome !== "job") throw new Error("expected job");
    await waitFor(() => deferred.calls.length >= 1);
    expect(deferred.calls[0]!.learningDesign.courseMode).toBe("legacy-course");
    expect(deferred.calls[0]!.learningDesign.contentPolicy.loadRules).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: "vocabulary-entry-count", maximum: 2 }),
        expect.objectContaining({ metric: "grammar-pattern-count", maximum: 1 })
      ])
    );
    deferred.settle();
  });

  it("Reviewer seam：缺省 deterministic-only；语义审查失败 → Job failed(QUALITY_GATE_FAILED)", async () => {
    const passing = await makeHarness();
    expect(passing.service.reviewMode).toBe("deterministic-only");

    const reviewer: LearningDesignReviewer = {
      review: async () => ({ pass: false, issues: ["案例题组覆盖不足"], suggestions: ["补充第二组案例"] })
    };
    const h = await makeHarness({ reviewer });
    expect(h.service.reviewMode).toBe("ai-augmented");
    const result = await h.service.trigger(h.courseId, "v1", "gen-review-1");
    if (result.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, result.job.jobId)) === "failed");
    const job = (await h.jobs.get(result.job.jobId))!;
    expect(job.status).toBe("failed");
    expect(job.attempts.at(-1)?.errorCode).toBe("QUALITY_GATE_FAILED");
  });

  it("同 key 同体重放 → 返回原 Job；同 key 异体 → 409 IDEMPOTENCY_KEY_REUSED", async () => {
    const h = await makeHarness();
    const first = await h.service.trigger(h.courseId, "v1", "gen-key-2");
    if (first.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "succeeded");

    const replay = await h.service.trigger(h.courseId, "v1", "gen-key-2");
    expect(replay.outcome).toBe("job");
    if (replay.outcome === "job") expect(replay.job.jobId).toBe(first.job.jobId);

    await expect(h.service.trigger(h.courseId, "v2", "gen-key-2")).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED"
    });
  });

  it("快照已留存的业务身份再触发 → outcome existing（永不重新生成）", async () => {
    const h = await makeHarness();
    const first = await h.service.trigger(h.courseId, "v1", "gen-key-3");
    if (first.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "succeeded");
    const job = (await h.jobs.get(first.job.jobId))!;

    const again = await h.service.trigger(h.courseId, "v1", "gen-key-3b");
    expect(again).toEqual({ outcome: "existing", snapshotId: job.snapshotId });
  });

  it("不同 key、同身份在途 → 复用在途 Job（不并行生成）", async () => {
    const deferred = deferredGenerator();
    const h = await makeHarness({ generator: deferred });
    const a = await h.service.trigger(h.courseId, "v1", "inflight-a");
    if (a.outcome !== "job") throw new Error("expected job");
    await waitFor(() => deferred.pending === 1);

    const b = await h.service.trigger(h.courseId, "v1", "inflight-b");
    expect(b.outcome).toBe("job");
    if (b.outcome === "job") expect(b.job.jobId).toBe(a.job.jobId);

    deferred.settle();
    await waitFor(async () => (await jobStatus(h, a.job.jobId)) === "succeeded");
  });

  it("生成器未配置 → 503 AI_UNAVAILABLE，不建 Job（不静默回落）", async () => {
    const h = await makeHarness({ generator: null });
    await expect(h.service.trigger(h.courseId, "v1", "gen-key-null")).rejects.toMatchObject({
      status: 503,
      code: "AI_UNAVAILABLE"
    });
    expect(await h.jobs.listAll()).toHaveLength(0);
  });

  it("blueprint 不在当前大纲 → 404 VERSION_NOT_FOUND；未知课程 → 404 COURSE_NOT_FOUND", async () => {
    const h = await makeHarness();
    await expect(h.service.trigger(h.courseId, "v9", "gen-key-404")).rejects.toMatchObject({
      status: 404,
      code: "VERSION_NOT_FOUND"
    });
    await expect(h.service.trigger("cnope", "v1", "gen-key-404b")).rejects.toMatchObject({
      status: 404,
      code: "COURSE_NOT_FOUND"
    });
  });
});

describe("GenerationService 失败与重试（spec §9.5）", () => {
  it("生成器传输失败 → failed(AI_UNAVAILABLE, retryable)；retry（自有键）→ attempt 2 成功、attempt 1 历史保留", async () => {
    const h = await makeHarness({ generator: new SucceedSecondGenerator() });
    const first = await h.service.trigger(h.courseId, "v1", "gen-key-f1");
    if (first.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "failed");
    const failedJob = (await h.jobs.get(first.job.jobId))!;
    expect(failedJob.attempts[0].errorCode).toBe("AI_UNAVAILABLE");

    const retried = await h.service.retry(first.job.jobId, "retry-key-1");
    expect(retried.status).toBe("queued");
    expect(retried.attempts).toHaveLength(2);
    expect(retried.attempts[1]).toMatchObject({ attemptNo: 2, key: "retry-key-1", eventId: null });

    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "succeeded");
    const done = (await h.jobs.get(first.job.jobId))!;
    expect(done.attempts).toHaveLength(2);
    expect(done.attempts[0].errorCode).toBe("AI_UNAVAILABLE"); // 历史保留
    expect(done.snapshotId).toMatch(/^snap-[0-9a-f]{16}$/);
  });

  it("锁内重核（2026-09-24 冻结重写，防御网）：生成运行中指针漂移 → failed(SYLLABUS_CHANGED)、无快照落盘；retry 被拒", async () => {
    const deferred = deferredGenerator();
    const h = await makeHarness({ generator: deferred });
    const first = await h.service.trigger(h.courseId, "v1", "gen-key-sc");
    if (first.outcome !== "job") throw new Error("expected job");
    await waitFor(() => deferred.pending === 1);

    // 用户路径的 fork 微调已冻结（SYLLABUS_LOCKED）；防御网经 store 层模拟指针漂移到 rev-2
    await expect(h.syllabusService.fineTune(h.courseId, { feedback: "调整大纲", expectedDraftRevision: 0 }, "tune-sc")).rejects.toMatchObject({
      status: 409,
      code: "SYLLABUS_LOCKED"
    });
    const pointer = await h.syllabusStore.readCurrentPointer(h.courseId);
    const rev1 = await h.syllabusStore.readRevision(h.courseId, `rev-${pointer.revisionNumber}`);
    const manifest2 = await h.syllabusStore.writeRevisionPackage(
      h.courseId,
      "rev-2",
      rev1!.content,
      { eventId: "evt-sc-defensive", key: "sc-defensive", requestHash: "h".repeat(64), targetSyllabusRevisionId: "syl-scdefensive001" },
      pointer.syllabusRevisionId,
      rev1!.manifest.courseTitle
    );
    await h.syllabusStore.writeCurrentPointer(h.courseId, {
      syllabusRevisionId: "syl-scdefensive001",
      revisionNumber: manifest2.revisionNumber,
      activation: pointer.activation!
    });
    const record = await h.syllabusStore.readCourse(h.courseId);
    await h.syllabusStore.saveCourse({ ...record!, currentSyllabusRevisionId: "syl-scdefensive001" });

    deferred.settle();
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "failed");
    const job = (await h.jobs.get(first.job.jobId))!;
    expect(job.attempts[0].errorCode).toBe("SYLLABUS_CHANGED");
    expect(await h.versionStore.hasSnapshotAt(h.courseId, job.syllabusRevisionId, "v1")).toBe(false);

    const eventLog = await readEventLog(h);
    expect(eventLog).toContain('"phase":"aborted"');

    await expect(h.service.retry(job.jobId, "retry-sc")).rejects.toMatchObject({ code: "SYLLABUS_CHANGED" });
  });

  it("retry：未知 Job → 404 JOB_NOT_FOUND；succeeded 后重试为幂等 no-op", async () => {
    const h = await makeHarness();
    await expect(h.service.retry("job-nope", "k")).rejects.toMatchObject({ status: 404, code: "JOB_NOT_FOUND" });

    const first = await h.service.trigger(h.courseId, "v1", "gen-key-r");
    if (first.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "succeeded");
    const noop = await h.service.retry(first.job.jobId, "retry-key-late");
    expect(noop.status).toBe("succeeded");
    expect(noop.attempts).toHaveLength(1);
  });
});

describe("GenerationService 启动恢复（spec §9.5/设计包 B.6）", () => {
  async function craftRunning(h: Harness): Promise<{ jobId: string; syllabusRevisionId: string }> {
    const key = "craft-key";
    const requestHash = "f".repeat(64);
    const job = await h.jobs.create({
      jobId: `job-craft-${Math.random().toString(16).slice(2, 8)}`,
      courseId: h.courseId,
      syllabusRevisionId: h.syllabusRevisionId,
      blueprintId: "v1",
      key,
      requestHash
    });
    const started = await h.events.appendStarted({
      key,
      courseId: h.courseId,
      action: "version-generate",
      requestHash,
      targetSyllabusRevisionId: h.syllabusRevisionId
    });
    await h.jobs.markRunning(job.jobId, { attemptNo: 1, eventId: started.id });
    return { jobId: job.jobId, syllabusRevisionId: h.syllabusRevisionId };
  }

  async function craftRunningWithSnapshot(h: Harness): Promise<{ jobId: string; snapshotId: string; syllabusRevisionId: string }> {
    const crafted = await craftRunning(h);
    const job = (await h.jobs.get(crafted.jobId))!;
    const revision = await h.syllabusStore.readRevision(h.courseId, `rev-${(await h.syllabusStore.readCurrentPointer(h.courseId)).revisionNumber}`);
    const payload = await new FakeVersionGenerator().generate({
      blueprint: revision!.content.versionBlueprints[0],
      teachingNorms: revision!.content.teachingNorms,
      learningDesign: revision!.content.teachingNorms.learningDesign,
      previousSummaries: []
    });
    const manifest = await h.versionStore.writeSnapshotPackage({
      courseId: h.courseId,
      syllabusRevisionId: crafted.syllabusRevisionId,
      blueprintId: "v1",
      content: payload.content,
      questions: payload.questions,
      attempt: { attemptNo: 1, eventId: job.attempts[0].eventId!, key: job.attempts[0].key, requestHash: job.attempts[0].requestHash },
      generatorStrategy: "fake-v1",
      validation: { status: "valid", gateVersion: QUALITY_GATE_VERSION, checkedAt: new Date().toISOString() },
      summaryForNextVersion: payload.summaryForNextVersion,
      tempKey: `craft-${job.jobId}`,
      contractRevisionId: revision!.content.contractRevisionId!
    });
    return { jobId: crafted.jobId, snapshotId: manifest.metadata.snapshotId, syllabusRevisionId: crafted.syllabusRevisionId };
  }

  it("running + 已提交快照（身份匹配 + sha 完整）→ 补 completed、Job succeeded；快照保留", async () => {
    const h = await makeHarness();
    const crafted = await craftRunningWithSnapshot(h);
    const stats = await h.service.startupGenerationRecovery();
    expect(stats.reconciled).toBeGreaterThanOrEqual(1);
    const job = (await h.jobs.get(crafted.jobId))!;
    expect(job.status).toBe("succeeded");
    expect(job.snapshotId).toBe(crafted.snapshotId);
    expect(await h.versionStore.hasSnapshotAt(h.courseId, crafted.syllabusRevisionId, "v1")).toBe(true);
    const eventLog = await readEventLog(h);
    expect(eventLog).toContain('"phase":"completed"');
  });

  it("running + 无快照（进程中断）→ EventLog aborted + failed(AI_UNAVAILABLE, retryable)", async () => {
    const h = await makeHarness();
    const crafted = await craftRunning(h);
    const stats = await h.service.startupGenerationRecovery();
    expect(stats.failed).toBeGreaterThanOrEqual(1);
    const job = (await h.jobs.get(crafted.jobId))!;
    expect(job.status).toBe("failed");
    expect(job.attempts[0].errorCode).toBe("AI_UNAVAILABLE");
    const eventLog = await readEventLog(h);
    expect(eventLog).toContain('"phase":"aborted"');
  });

  it("running + 损坏快照（content 字节被改，sha 不符）→ recovery-required + 快照隔离", async () => {
    const h = await makeHarness();
    const crafted = await craftRunningWithSnapshot(h);
    const snapPath = join(h.root, "versions", h.courseId, crafted.syllabusRevisionId, "v1", crafted.snapshotId, "content.json");
    await writeFile(snapPath, (await readFile(snapPath, "utf8")) + " ", "utf8");

    const stats = await h.service.startupGenerationRecovery();
    expect(stats.recoveryRequired).toBeGreaterThanOrEqual(1);
    const job = (await h.jobs.get(crafted.jobId))!;
    expect(job.status).toBe("recovery-required");
    expect(await h.versionStore.hasSnapshotAt(h.courseId, crafted.syllabusRevisionId, "v1")).toBe(false); // 已隔离
  });

  it("queued Job 冷启动自动续跑 → succeeded", async () => {
    const deferred = deferredGenerator();
    const h = await makeHarness({ generator: deferred });
    const first = await h.service.trigger(h.courseId, "v1", "gen-key-q");
    if (first.outcome !== "job") throw new Error("expected job");
    await waitFor(() => deferred.pending === 1);

    // 手工构造 queued 残留 Job（v2，同修订；从未开跑）
    await h.jobs.create({
      jobId: "job-queued",
      courseId: h.courseId,
      syllabusRevisionId: h.syllabusRevisionId,
      blueprintId: "v2",
      key: "queued-key",
      requestHash: "c".repeat(64)
    });

    deferred.settle(); // 放行 v1 → 正常完成
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "succeeded");

    const stats = await h.service.startupGenerationRecovery();
    expect(stats.resumed).toBeGreaterThanOrEqual(1);
    await waitFor(() => deferred.pending === 1);
    deferred.settle();
    await waitFor(async () => (await jobStatus(h, "job-queued")) === "succeeded");
  });
});

describe("GenerationService 辅助语义", () => {
  it("previousSummaries 上下文：同修订更早 blueprint 的快照摘要进入生成上下文", async () => {
    const calls: VersionGenerationContext[] = [];
    const recording: VersionGenerationStrategy = {
      generate: async (context) => {
        calls.push(context);
        return new FakeVersionGenerator().generate(context);
      }
    };
    const h = await makeHarness({ generator: recording });
    const v1 = await h.service.trigger(h.courseId, "v1", "ctx-v1");
    if (v1.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, v1.job.jobId)) === "succeeded");

    const v2 = await h.service.trigger(h.courseId, "v2", "ctx-v2");
    if (v2.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, v2.job.jobId)) === "succeeded");

    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(calls[0].previousSummaries).toEqual([]);
    expect(calls[1].previousSummaries.length).toBeGreaterThan(0);
    // 摘要与 v1 快照 manifest 记录完全一致（spec §9.7）
    const v1Job = (await h.jobs.get(v1.job.jobId))!;
    const v1Snap = await h.versionStore.readSnapshot(h.courseId, h.syllabusRevisionId, "v1", v1Job.snapshotId!);
    expect(calls[1].previousSummaries).toEqual([v1Snap!.manifest.metadata.summaryForNextVersion]);
  });

  it("status：未知 Job → 404 JOB_NOT_FOUND；已知 Job 返回记录", async () => {
    const h = await makeHarness();
    await expect(h.service.status("job-nope")).rejects.toMatchObject({ status: 404, code: "JOB_NOT_FOUND" });
    const first = await h.service.trigger(h.courseId, "v1", "gen-key-s");
    if (first.outcome !== "job") throw new Error("expected job");
    const record = await h.service.status(first.job.jobId);
    expect(record.jobId).toBe(first.job.jobId);
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "succeeded");
  });
});

describe("GenerationService（Task 5：Contract revision 溯源与一致性）", () => {
  it("成功生成的快照 manifest 绑定当前 SyllabusRevision 的 contractRevisionId；重启后读取一致", async () => {
    const h = await makeHarness();
    const result = await h.service.trigger(h.courseId, "v1", "trace-gen-1");
    if (result.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, result.job.jobId)) === "succeeded");
    const jobRecord = (await h.jobs.get(result.job.jobId))!;
    const snapshot = await h.versionStore.readSnapshot(h.courseId, h.syllabusRevisionId, "v1", jobRecord.snapshotId!);
    expect(snapshot?.manifest.metadata.contractRevisionId).toBe(h.contractRevisionId);
    // 重启语义：新实例读同一包
    const reopened = new VersionStore(h.versionStore.versionsRoot, join(h.root, "quarantine"));
    const again = await reopened.readSnapshot(h.courseId, h.syllabusRevisionId, "v1", jobRecord.snapshotId!);
    expect(again?.manifest.metadata.contractRevisionId).toBe(h.contractRevisionId);
  });

  it("旧大纲 + 新已批准 Contract → 拒绝（新 Version 只能绑定当前 ApprovedContract），生成器零调用", async () => {
    const deferred = deferredGenerator();
    const h = await makeHarness({ generator: deferred });

    // 批准新 Contract revision：revise fork 自当前 approved → approve 为 rev-2
    const revised = await h.syllabusService.reviseContract(h.courseId, { feedback: "掌握标准更严格", expectedDraftRevision: 0 }, "trace-revise-1");
    const approved2 = await h.syllabusService.approveContract(h.courseId, { expectedDraftRevision: revised.draftRevision }, "trace-approve-2");
    expect(approved2.contractRevisionId).not.toBe(h.contractRevisionId);

    // 旧大纲（绑定 ctr-A）仍激活，但 current 已是 ctr-B → 生成被拒
    const result = await h.service.trigger(h.courseId, "v1", "trace-gen-3");
    if (result.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, result.job.jobId)) === "failed");
    const job = await h.jobs.get(result.job.jobId);
    expect(job?.attempts.at(-1)?.errorCode).toBe("CONTRACT_NOT_APPROVED");
    expect(deferred.calls).toHaveLength(0); // 生成器零调用
  });

  it("SyllabusRevision 无 Contract 绑定（shim/历史课程）→ 拒绝生成正式快照（CONTRACT_NOT_APPROVED）", async () => {
    const h = await makeHarness();
    // shim 路径种子：大纲草稿无 contractRevisionId（contractGenerator 虽在场但未 approve）
    const shimCourse = await h.syllabusService.generateOutline({ userBrief: "旧式课程" }, "trace-shim-gk");
    await h.syllabusService.activate(shimCourse.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "trace-shim-ak");

    const result = await h.service.trigger(shimCourse.courseId, "v1", "trace-gen-2");
    if (result.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, result.job.jobId)) === "failed");
    const job = await h.jobs.get(result.job.jobId);
    expect(job?.attempts.at(-1)?.errorCode).toBe("CONTRACT_NOT_APPROVED");
    // 未产生任何快照
    const blueprints = await h.versionStore.listSnapshots(shimCourse.courseId, "syl-any000000000001", "v1");
    expect(blueprints).toEqual([]);
  });
});

describe("trigger 对既有失败 Job 的语义（2026-09-23 学习页启动流修复）", () => {
  it("同身份存在 failed Job → 返回该 Job（202 语义），不再 409——页面轮询见失败并可用 retry", async () => {
    const failing = new (class extends FakeVersionGenerator {
      async generate(): Promise<never> {
        throw new (await import("../../src/modules/ai/ai-gateway.js")).AIGatewayError("INVALID_RESPONSE", "坏输出");
      }
    })();
    const h = await makeHarness({ generator: failing });
    const first = await h.service.trigger(h.courseId, "v1", "reuse-fail-1");
    if (first.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await jobStatus(h, first.job.jobId)) === "failed");

    // 新 key 触发同身份 → 返回既有 failed Job（而非 409）
    const second = await h.service.trigger(h.courseId, "v1", "reuse-fail-2");
    expect(second.outcome).toBe("job");
    if (second.outcome === "job") expect(second.job.jobId).toBe(first.job.jobId);

    // 专用 retry 仍可恢复原 Job（attempt+1）
    const retried = await h.service.retry(first.job.jobId, "reuse-fail-3");
    expect(retried.jobId).toBe(first.job.jobId);
  });
});
