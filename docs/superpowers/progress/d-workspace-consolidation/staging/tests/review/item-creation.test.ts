import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { GenerationService } from "../../src/modules/generation/generation-service.js";
import { GenerationJobStore } from "../../src/modules/generation/job-store.js";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import { FakeVersionGenerator, type VersionGenerationStrategy, type VersionGenerationContext, type GeneratedVersionPayload } from "../../src/modules/generation/version-generator.js";
import { LearningService } from "../../src/modules/learning/learning-service.js";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import { createReviewItemsFromSession, type ReviewItemCreationDeps } from "../../src/modules/review/item-creation.js";
import { recoverReviewMarkers } from "../../src/modules/review/rebuild.js";
import { rebuildMarkerSchema, type ReviewItem } from "../../src/modules/review/review-schema.js";
import { ReviewStore } from "../../src/modules/review/review-store.js";
import type { LearningSessionRecord } from "../../src/shared/learning-contracts.js";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }))
  );
});

async function makeTempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

/**
 * 在 Fake 快照上追加两道可复习单选题（可选绑定挂到 practice 活动）——
 * 使单个快照内期望复习项 ≥ 3，覆盖「部分项失败」等场景（Fake 契约默认只产 1 道 reviewable 题）。
 */
class ExtraQuestionsFake implements VersionGenerationStrategy {
  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    const payload = await new FakeVersionGenerator().generate(context);
    const id = context.blueprint.id;
    for (const extra of [1, 2]) {
      payload.questions.questions.push({
        id: `${id}-q-extra${extra}`,
        type: "single-choice",
        prompt: `追加复习题 ${extra}：「${context.blueprint.title}」的范围边界是？`,
        feedback: { correct: "正确。", incorrect: "范围以课程介绍为准。" },
        knowledgePointIds: [`${id}-scope`],
        reviewable: true,
        choices: [
          { id: "c-a", text: context.blueprint.scope },
          { id: "c-b", text: "课程之外的主题" }
        ],
        correctChoiceId: "c-a"
      });
    }
    const practice = payload.content.activities.find((activity) => activity.completionRule.type === "required-questions-correct");
    if (practice !== undefined) {
      let order = practice.questionBindings.length;
      for (const extra of [1, 2]) {
        practice.questionBindings.push({
          bindingId: `${practice.id}-bind-extra${extra}`,
          questionId: `${id}-q-extra${extra}`,
          placement: "activity-end",
          required: false,
          order
        });
        order += 1;
      }
    }
    return payload;
  }
}

/** 故障注入 store：按写入序号让 saveItem 抛错（marker 写入不受影响——只有 item 写入会失败）。 */
class FailingItemStore extends ReviewStore {
  private itemWrites = 0;
  constructor(root: string, private readonly failOnItemWrite: (writeIndex: number) => boolean) {
    super(root);
  }
  async saveItem(item: ReviewItem): Promise<void> {
    this.itemWrites += 1;
    if (this.failOnItemWrite(this.itemWrites)) throw new Error(`injected item write failure #${this.itemWrites}`);
    await super.saveItem(item);
  }
}

interface Harness {
  service: LearningService;
  courseId: string;
  root: string;
  versionStore: VersionStore;
  learningStore: LearningStore;
  reviewStore: ReviewStore;
  hookDeps: () => ReviewItemCreationDeps;
}

async function makeHarness(reviewStore?: ReviewStore): Promise<Harness> {
  const root = await makeTempDir("review-creation-");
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
  const generation = new GenerationService({
    syllabus: syllabusStore,
    contractStore,
    versions: versionStore,
    jobs,
    events,
    lock,
    generator: new ExtraQuestionsFake(),
    strategyName: "fake-v1"
  });
  const learningStore = new LearningStore(join(root, "learning", "sessions"), join(root, "learning", "progress"));
  const effectiveReviewStore = reviewStore ?? new ReviewStore(join(root, "review"));
  const hookDeps = (): ReviewItemCreationDeps => ({
    review: effectiveReviewStore,
    versions: versionStore,
    now: () => new Date("2026-09-21T08:00:00Z")
  });
  const service = new LearningService({
    syllabus: syllabusStore,
    versions: versionStore,
    learning: learningStore,
    lock,
    onVersionCompleted: (courseId, session) => createReviewItemsFromSession(hookDeps(), courseId, session)
  });

  // 种子走完整契约链（计划校对 2026-09-21 #1：seed → approve → outline → activate → generate）
  const seeded = await syllabusService.generateContract({ seed: "我想学日语五十音和自我介绍" }, "seed-ck");
  const approved = await syllabusService.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, "seed-ca");
  await syllabusService.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, "seed-gk");
  await syllabusService.activate(seeded.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "seed-ak");
  const v1 = await generation.trigger(seeded.courseId, "v1", "seed-gen-v1");
  if (v1.outcome !== "job") throw new Error("expected job");
  await waitFor(async () => (await generation.status(v1.job.jobId)).status === "succeeded");
  return { service, courseId: seeded.courseId, root, versionStore, learningStore, reviewStore: effectiveReviewStore, hookDeps };
}

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("waitFor timeout");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** 走完 v1 主线并返回落盘后的会话记录（含 attempts 与 endedAt）。 */
async function completeV1(h: Harness, wrongFirst: boolean): Promise<LearningSessionRecord> {
  const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "sess-key");
  const view = await h.service.getLearningView(session.sessionId);
  for (const activity of view.activities) {
    if (activity.completionRule.type === "required-questions-correct") {
      for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
        if (wrongFirst) await h.service.submitAttempt(session.sessionId, binding.bindingId, "c-b"); // 判错 → 错题来源
        await h.service.submitAttempt(session.sessionId, binding.bindingId, "c-a"); // 判对 → 达标
      }
    }
    await h.service.completeActivity(session.sessionId, activity.id);
  }
  await h.service.completeVersion(session.sessionId);
  const stored = await h.learningStore.readSession(session.sessionId);
  if (stored === null) throw new Error("session not persisted");
  return stored;
}

describe("复习项创建钩子（spec §4 映射 + 标记先行 + 幂等）", () => {
  it("§4.0 创建期映射：incorrect→wrong-answer/gap-found；未答 reviewable→reviewable/null；全对不预支通过", async () => {
    const h = await makeHarness();
    const session = await completeV1(h, true);
    const items = await h.reviewStore.listItems(h.courseId);
    expect(items.map((item) => [item.questionId, item.origin, item.lastResult]).sort()).toEqual([
      ["v1-q-1", "wrong-answer", "gap-found"],
      ["v1-q-extra1", "reviewable", null],
      ["v1-q-extra2", "reviewable", null]
    ]);
    const wrong = items.find((item) => item.origin === "wrong-answer")!;
    expect(wrong.sourceSnapshotId).toBe(session.snapshotId);
    expect(wrong.sourceBlueprintId).toBe("v1");
    expect(wrong.originBindingId).toMatch(/-bind-req$/);
    expect(wrong.status).toBe("pending");
    expect(wrong.passStreak).toBe(0);
    expect(wrong.nextReviewAt).toBe(wrong.createdAt); // 初始 = 创建时刻（spec §4 步骤 4）
    expect(wrong.knowledgePointIds).toEqual(["v1-core"]);
    // self-check 题 reviewable=false → 不产生复习项
    expect(items.some((item) => item.questionId.includes("self") || item.questionId === "v1-q-2")).toBe(false);

    // 全对路径：q1 判对 → reviewable 来源、不预支复习通过；无 wrong-answer 项
    const h2 = await makeHarness();
    await completeV1(h2, false);
    const items2 = await h2.reviewStore.listItems(h2.courseId);
    expect(items2.find((item) => item.questionId === "v1-q-1")).toMatchObject({ origin: "reviewable", lastResult: null });
    expect(items2.some((item) => item.origin === "wrong-answer")).toBe(false);
  });

  it("标记先于任何 item 写入：item 写入全失败 → 无 item、标记留存、主线完成仍成功", async () => {
    const failing = new FailingItemStore(join(await makeTempDir("review-fail-"), "review"), () => true);
    const h = await makeHarness(failing);
    const session = await completeV1(h, true);
    expect(session.endedAt).not.toBeNull(); // 主线完成不回滚
    expect(await failing.listItems(h.courseId)).toEqual([]);
    const markers = await failing.listMarkers();
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ courseId: h.courseId, snapshotId: session.snapshotId });
  });

  it("部分项失败 → 已写入项留存、标记留存；主线完成仍成功", async () => {
    const partial = new FailingItemStore(join(await makeTempDir("review-partial-"), "review"), (n) => n === 2);
    const h = await makeHarness(partial);
    const session = await completeV1(h, true);
    expect(session.endedAt).not.toBeNull();
    const items = await partial.listItems(h.courseId);
    expect(items).toHaveLength(1); // 写序第一项（v1-q-1）已落盘，其后失败
    const markers = await partial.listMarkers();
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ snapshotId: session.snapshotId });
  });

  it("同题去重：钩子重放零新增；成功后标记删除", async () => {
    const h = await makeHarness();
    const session = await completeV1(h, true);
    const before = await h.reviewStore.listItems(h.courseId);
    // 模拟重复触发同一会话（崩溃重放/恢复与实时创建并发由同一自然键挡住）
    await createReviewItemsFromSession(h.hookDeps(), h.courseId, session);
    await createReviewItemsFromSession(h.hookDeps(), h.courseId, session);
    expect(await h.reviewStore.listItems(h.courseId)).toHaveLength(before.length);
    expect(await h.reviewStore.listMarkers()).toEqual([]);
  });
});

describe("startupReviewRecovery（spec §4.1：幂等补齐 + fail-closed）", () => {
  it("缺失项幂等补齐 → 标记删除 → 无重复；重复恢复零新增直接删标记", async () => {
    const partial = new FailingItemStore(join(await makeTempDir("review-recover-"), "review"), (n) => n === 2);
    const h = await makeHarness(partial);
    const session = await completeV1(h, true);
    expect(await partial.listItems(h.courseId)).toHaveLength(1);
    expect(await partial.listMarkers()).toHaveLength(1);

    const warns: string[] = [];
    await recoverReviewMarkers(
      { review: partial, versions: h.versionStore, learning: h.learningStore, now: () => new Date(), warn: (m) => warns.push(m) },
      (_courseId, action) => action() // 单线程测试注入恒等执行器；课程锁由 app.ts 装配层注入
    );
    expect(await partial.listItems(h.courseId)).toHaveLength(3); // 缺失 2 项补齐
    expect(await partial.listMarkers()).toEqual([]);
    expect(warns.some((message) => message.includes("recovery completed 2 missing"))).toBe(true);

    // 重复恢复（标记再现但项已齐）→ 零写入、直接删标记
    await partial.writeMarker(
      rebuildMarkerSchema.parse({
        courseId: h.courseId,
        snapshotId: session.snapshotId,
        syllabusRevisionId: session.syllabusRevisionId,
        blueprintId: "v1",
        requestedAt: new Date().toISOString()
      })
    );
    await recoverReviewMarkers(
      { review: partial, versions: h.versionStore, learning: h.learningStore, now: () => new Date(), warn: () => {} },
      (_courseId, action) => action()
    );
    expect(await partial.listItems(h.courseId)).toHaveLength(3);
    expect(await partial.listMarkers()).toEqual([]);
  });

  it("孤儿标记（无对应会话）保留 + 告警，不自动销毁证据", async () => {
    const h = await makeHarness();
    await h.reviewStore.writeMarker(
      rebuildMarkerSchema.parse({
        courseId: h.courseId,
        snapshotId: "snap-ffffffffffffffff",
        syllabusRevisionId: "syl-aaaaaaaaaaaaaaaa",
        blueprintId: "v1",
        requestedAt: new Date().toISOString()
      })
    );
    const warns: string[] = [];
    await recoverReviewMarkers(
      { review: h.reviewStore, versions: h.versionStore, learning: h.learningStore, now: () => new Date(), warn: (m) => warns.push(m) },
      (_courseId, action) => action()
    );
    expect(await h.reviewStore.listMarkers()).toHaveLength(1); // fail-closed 保留
    expect(warns.some((message) => message.includes("no ended learning session"))).toBe(true);
  });

  it("快照不可读 → 标记保留 + 告警（fail-closed，不补齐不销毁）", async () => {
    const h = await makeHarness();
    const session = await completeV1(h, true);
    await rm(join(h.root, "versions", h.courseId, session.syllabusRevisionId, "v1", session.snapshotId), { recursive: true, force: true });
    await h.reviewStore.writeMarker(
      rebuildMarkerSchema.parse({
        courseId: h.courseId,
        snapshotId: session.snapshotId,
        syllabusRevisionId: session.syllabusRevisionId,
        blueprintId: "v1",
        requestedAt: new Date().toISOString()
      })
    );
    const warns: string[] = [];
    await recoverReviewMarkers(
      { review: h.reviewStore, versions: h.versionStore, learning: h.learningStore, now: () => new Date(), warn: (m) => warns.push(m) },
      (_courseId, action) => action()
    );
    expect(await h.reviewStore.listMarkers()).toHaveLength(1);
    expect(warns.some((message) => message.includes("snapshot unreadable"))).toBe(true);
  });
});

describe("锁纪律（spec §4 硬约束：钩子/补齐核心源码无锁调用）", () => {
  it("item-creation.ts 与 rebuild.ts 源码不出现 withLock；装配层注入课程锁", () => {
    const itemCreation = readFileSync(new URL("../../src/modules/review/item-creation.ts", import.meta.url), "utf8");
    const rebuild = readFileSync(new URL("../../src/modules/review/rebuild.ts", import.meta.url), "utf8");
    expect(itemCreation).not.toContain("withLock");
    expect(rebuild).not.toContain("withLock");
    // 恢复器串行化落点在装配层（app.ts）
    const app = readFileSync(new URL("../../src/server/app.ts", import.meta.url), "utf8");
    expect(app).toContain("lock.withLock(courseId, action)");
  });
});

it("legacy review rebuild deduplicates a source-union item without optional sourceSnapshotId", async () => {
  const h = await makeHarness();
  const session = await completeV1(h, true);
  const items = await h.reviewStore.listItems(h.courseId);
  const first = items[0]!;
  const { sourceSnapshotId: _legacyField, ...sourceOnly } = first;
  await h.reviewStore.saveItem(sourceOnly);
  await createReviewItemsFromSession(h.hookDeps(), h.courseId, session);
  expect(await h.reviewStore.listItems(h.courseId)).toHaveLength(3);
});
