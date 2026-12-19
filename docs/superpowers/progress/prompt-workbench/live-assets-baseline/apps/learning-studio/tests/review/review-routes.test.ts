import { VersionStore } from "../../src/modules/generation/version-store.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import { FakeVersionGenerator, type VersionGenerationStrategy, type VersionGenerationContext, type GeneratedVersionPayload } from "../../src/modules/generation/version-generator.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { newReviewItemId, reviewItemSchema, type ReviewItem } from "../../src/modules/review/review-schema.js";
import { ReviewStore } from "../../src/modules/review/review-store.js";
import type { FastifyInstance } from "fastify";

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

/** 与 item-creation.test 相同：追加两道可复习单选，使队列/会话有多个条目。 */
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

/** 生成 Job 等待：截止时间制（全量套件并发负载下 2s 固定预算会偶发耗尽 → 响亮报错而非静默带 undefined 继续）。 */
async function waitForGeneration(app: FastifyInstance, courseId: string, jobId: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const poll = await app.inject({ method: "GET", url: `/api/courses/${courseId}/generation-jobs/${jobId}` });
    const status = poll.json().status as string;
    if (status === "succeeded") return;
    if (status === "failed" || status === "recovery-required") {
      throw new Error(`generation ended as ${status}: ${String(poll.body).slice(0, 300)}`);
    }
    if (Date.now() > deadline) throw new Error(`generation poll timeout (${timeoutMs}ms): ${String(poll.body).slice(0, 300)}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

interface App {
  app: FastifyInstance;
  courseId: string;
  runtimeRoot: string;
}

async function makeAppAndCompleteV1(tag: string, wrongFirst: boolean): Promise<App> {
  const dataRoot = await makeTempDir("review-routes-data-");
  const runtimeRoot = await makeTempDir("review-routes-runtime-");
  const app = await buildServer({
    catalog: new FileCourseCatalog(dataRoot),
    runtimeRoot,
    outlineGenerator: new FakeOutlineGenerator(),
    contractGenerator: new FakeContractGenerator(),
    versionGenerator: new ExtraQuestionsFake()
  });

  // 契约链种子（计划校对 2026-09-21 #1）
  const seeded = await app.inject({
    method: "POST",
    url: "/api/authoring/contract/generate",
    headers: { "idempotency-key": `rr-ck-${tag}` },
    payload: { seed: "我想学日语五十音和自我介绍" }
  });
  const courseId = seeded.json().courseId as string;
  const approved = await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/contract/approve`,
    headers: { "idempotency-key": `rr-ca-${tag}` },
    payload: { expectedDraftRevision: 0 }
  });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/generate`,
    headers: { "idempotency-key": `rr-gk-${tag}` },
    payload: { contractRevisionId: approved.json().contractRevisionId }
  });
  const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/activate`,
    headers: { "idempotency-key": `rr-ak-${tag}` },
    payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
  });

  // 生成 v1 → 学习 → 完成（wrongFirst 决定是否制造错题）
  const start = await app.inject({
    method: "POST",
    url: `/api/courses/${courseId}/versions/v1/generation`,
    headers: { "idempotency-key": `rr-gen-${tag}` }
  });
  const jobId = start.json().jobId as string;
  await waitForGeneration(app, courseId, jobId);
  const created = await app.inject({
    method: "POST",
    url: "/api/learning/sessions",
    headers: { "idempotency-key": `rr-sess-${tag}` },
    payload: { courseId, blueprintId: "v1" }
  });
  const sessionId = created.json().session.sessionId as string;
  const view = await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` });
  const body = view.json();
  for (const activity of body.activities) {
    if (activity.completionRule.type === "required-questions-correct") {
      for (const binding of activity.questionBindings.filter((entry: { required: boolean }) => entry.required)) {
        if (wrongFirst) {
          await app.inject({
            method: "POST",
            url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
            payload: { answer: "c-b" }
          });
        }
        await app.inject({
          method: "POST",
          url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
          payload: { answer: "c-a" }
        });
      }
    }
    await app.inject({ method: "POST", url: `/api/learning/sessions/${sessionId}/activities/${activity.id}/complete` });
  }
  await app.inject({ method: "POST", url: `/api/learning/sessions/${sessionId}/complete-version` });
  return { app, courseId, runtimeRoot };
}

/** 直接经存储层补一个复习项（会话上界/掌握聚合的造数用）。 */
async function seedItem(runtimeRoot: string, courseId: string, snapshotId: string, overrides: Partial<ReviewItem> = {}): Promise<ReviewItem> {
  const store = new ReviewStore(join(runtimeRoot, "review"));
  const now = new Date("2026-09-21T08:00:00Z").toISOString();
  const item = reviewItemSchema.parse({
    itemId: newReviewItemId(),
    courseId,
    questionId: "v1-q-1",
    sourceSnapshotId: snapshotId,
    sourceBlueprintId: "v1",
    sourceActivityId: null,
    originBindingId: null,
    knowledgePointIds: [],
    origin: "reviewable",
    status: "pending",
    passStreak: 0,
    lastResult: null,
    nextReviewAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides
  });
  await store.saveItem(item);
  return item;
}

describe("复习 API：summary / queue（脱敏 + 到期过滤，spec §6）", () => {
  it("summary 计数与到期队列；queue 脱敏无正确答案", async () => {
    const { app, courseId } = await makeAppAndCompleteV1("s1", true);
    const summary = await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` });
    expect(summary.json()).toMatchObject({ courseId, pending: 3, due: 3, mastered: 0, needsReview: 0, wrongAnswerOpen: 1 });

    const queue = await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/queue` });
    const entries = queue.json().entries as Array<{ itemId: string; question: { choices?: Array<{ id: string }> } }>;
    expect(entries).toHaveLength(3);
    const raw = JSON.stringify(queue.json());
    expect(raw).not.toContain("correctChoiceId");
    expect(raw).not.toContain("correctChoiceIds");
    expect(raw).not.toContain("accepted");
    expect(raw).not.toContain('"feedback"');
    await app.close();
  });

  it("非法 courseId → 404；无复习数据 → 空计数/空队列", async () => {
    const { app, courseId } = await makeAppAndCompleteV1("s1b", true);
    const missing = await app.inject({ method: "GET", url: "/api/review/courses/Xinvalid/summary" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("COURSE_NOT_FOUND");

    // 未学习课程：合法 courseId、无复习数据 → 空计数（课程页轮询语义）
    const dataRoot2 = await makeTempDir("review-routes-empty-data-");
    const runtimeRoot2 = await makeTempDir("review-routes-empty-runtime-");
    const app2 = await buildServer({
      catalog: new FileCourseCatalog(dataRoot2),
      runtimeRoot: runtimeRoot2,
      outlineGenerator: new FakeOutlineGenerator(),
      contractGenerator: new FakeContractGenerator(),
      versionGenerator: new ExtraQuestionsFake()
    });
    const seeded = await app2.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "rr-ck-empty" },
      payload: { seed: "我想学日语五十音和自我介绍" }
    });
    const emptyCourse = seeded.json().courseId as string;
    const emptySummary = await app2.inject({ method: "GET", url: `/api/review/courses/${emptyCourse}/summary` });
    expect(emptySummary.json()).toMatchObject({ pending: 0, due: 0, mastered: 0, needsReview: 0, wrongAnswerOpen: 0 });
    const emptyQueue = await app2.inject({ method: "GET", url: `/api/review/courses/${emptyCourse}/queue` });
    expect(emptyQueue.json().entries).toEqual([]);
    await app2.close();
    await app.close();
    void courseId;
  });
});

describe("复习 API：POST sessions（幂等 + 模式语义 + 上界 + 空队列，spec §3.2/§6）", () => {
  it("到期复习会话：201 创建、同键重放 200 原会话、同键异体 409", async () => {
    const { app, courseId } = await makeAppAndCompleteV1("s2", true);
    const created = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-review-sess-1", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    expect(created.statusCode).toBe(201);
    const session = created.json().session;
    expect(session.mode).toBe("review");
    expect(session.items).toHaveLength(3);
    expect(session.endedAt).toBeNull();

    const replay = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-review-sess-1", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().session.reviewSessionId).toBe(session.reviewSessionId);
    expect(replay.json().created).toBe(false);

    const conflict = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-review-sess-1", "Content-Type": "application/json" },
      payload: { courseId, mode: "wrong-answer" }
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().code).toBe("IDEMPOTENCY_KEY_REUSED");

    // 无 Idempotency-Key → 400
    const noKey = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      payload: { courseId, mode: "review" }
    });
    expect(noKey.statusCode).toBe(400);
    // 非法 mode → 400 INVALID_REVIEW_MODE
    const badMode = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-review-sess-bad", "Content-Type": "application/json" },
      payload: { courseId, mode: "mock" }
    });
    expect(badMode.statusCode).toBe(400);
    expect(badMode.json().code).toBe("INVALID_REVIEW_MODE");
    await app.close();
  });

  it("错题重练不受到期约束；无错题/无到期项 → 404 REVIEW_QUEUE_EMPTY", async () => {
    const { app, courseId } = await makeAppAndCompleteV1("s3", true);
    // 先把唯一错题判对一次 → nextReviewAt +1 天（不再到期）且未 mastered
    const reviewStart = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-warmup", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    const warm = reviewStart.json().session;
    const wrongEntry = warm.items.find((entry: { itemId: string }) => entry.itemId !== "");
    void wrongEntry;
    // 逐题判对（全部 pass）→ 项不再到期
    for (const entry of warm.items as Array<{ itemId: string }>) {
      await app.inject({
        method: "POST",
        url: `/api/review/sessions/${warm.reviewSessionId}/items/${entry.itemId}/attempts`,
        payload: { answer: "c-a" }
      });
    }
    const dueAfter = await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` });
    expect(dueAfter.json().due).toBe(0); // 全部 +1/+3/+7 天后

    // 到期会话 → 空队列 404
    const dueSession = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-due-empty", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    expect(dueSession.statusCode).toBe(404);
    expect(dueSession.json().code).toBe("REVIEW_QUEUE_EMPTY");

    // 错题重练不受到期约束 → 仍可建（只含 origin wrong-answer 未 mastered）
    const wrongDrill = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-wrong-drill", "Content-Type": "application/json" },
      payload: { courseId, mode: "wrong-answer" }
    });
    expect(wrongDrill.statusCode).toBe(201);
    expect(wrongDrill.json().session.items).toHaveLength(1); // 只有错题来源的那一项
    await app.close();

    // 全对课程：无错题 → wrong-answer 404
    const clean = await makeAppAndCompleteV1("s3b", false);
    const cleanDrill = await clean.app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-clean-drill", "Content-Type": "application/json" },
      payload: { courseId: clean.courseId, mode: "wrong-answer" }
    });
    expect(cleanDrill.statusCode).toBe(404);
    expect(cleanDrill.json().code).toBe("REVIEW_QUEUE_EMPTY");
    await clean.app.close();
  });

  it("会话 items ≤ 20 上界（到期升序截断）", async () => {
    const { app, courseId, runtimeRoot } = await makeAppAndCompleteV1("s4", true);
    const summary = await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` });
    const snapshotId = ((await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/queue` })).json().entries[0] as {
      sourceSnapshotId: string;
    }).sourceSnapshotId;
    void summary;
    const versions = new VersionStore(join(runtimeRoot, "versions"), join(runtimeRoot, "quarantine"));
    const location = (await versions.locateSnapshot(courseId, snapshotId))!;
    const original = (await versions.readSnapshot(courseId, location.syllabusRevisionId, location.blueprintId, snapshotId))!;
    const questions = Array.from({ length: 25 }, (_, index) => ({ ...original.questions.questions[0]!, id: `v1-q-bulk-${index}` }));
    const activity = { ...original.content.activities[0]!,
      questionBindings: questions.map((question, order) => ({ bindingId: `bulk-binding-${order}`, questionId: question.id,
        required: false, placement: "activity-end" as const, order })),
      completionRule: { type: "content-read" as const } };
    const bulk = await versions.writeSnapshotPackage({ courseId, syllabusRevisionId: location.syllabusRevisionId, blueprintId: "bulk",
      content: { activities: [activity] }, questions: { questions },
      attempt: { attemptNo: 1, eventId: "bulk", key: "bulk", requestHash: "bulk" }, generatorStrategy: "explicit-test-fixture",
      validation: { status: "valid", gateVersion: "test", checkedAt: new Date().toISOString() },
      summaryForNextVersion: "Bulk review fixture", tempKey: "bulk", contractRevisionId: original.manifest.metadata.contractRevisionId! });
    for (const question of questions) {
      await seedItem(runtimeRoot, courseId, bulk.metadata.snapshotId, { questionId: question.id, sourceBlueprintId: "bulk", origin: "reviewable", nextReviewAt: new Date("2026-09-01T00:00:00Z").toISOString() });
    }
    const created = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-cap", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().session.items).toHaveLength(20);
    await app.close();
  });
});

describe("复习 API：attempts（服务端判题 + 调度推进 + 自动闭合 + 归属校验）", () => {
  it("判错 → gap-found/needs-review/+1 天；判对 → pass；全答完自动闭合；重复作答 409", async () => {
    const { app, courseId } = await makeAppAndCompleteV1("s5", true);
    const created = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-att", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    const session = created.json().session as { reviewSessionId: string; items: Array<{ itemId: string; questionId: string }> };

    // 判错（c-b）→ gap-found + needs-review + nextReviewAt ≈ 明天
    const wrong = await app.inject({
      method: "POST",
      url: `/api/review/sessions/${session.reviewSessionId}/items/${session.items[0].itemId}/attempts`,
      payload: { answer: "c-b" }
    });
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json()).toMatchObject({ result: "gap-found", judged: "incorrect", sessionEnded: false });
    expect(wrong.json().feedback).not.toBe("");
    const nextDay = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    expect(wrong.json().nextReviewAt.slice(0, 10)).toBe(nextDay);

    // 重复作答同一 item → 409
    const repeat = await app.inject({
      method: "POST",
      url: `/api/review/sessions/${session.reviewSessionId}/items/${session.items[0].itemId}/attempts`,
      payload: { answer: "c-a" }
    });
    expect(repeat.statusCode).toBe(409);

    // 剩余两题判对 → 最后一题触发自动闭合
    let last;
    for (const entry of session.items.slice(1)) {
      last = await app.inject({
        method: "POST",
        url: `/api/review/sessions/${session.reviewSessionId}/items/${entry.itemId}/attempts`,
        payload: { answer: "c-a" }
      });
      expect(last.json().result).toBe("pass");
      expect(last.json().judged).toBe("correct");
    }
    expect(last.json().sessionEnded).toBe(true);

    // 会话视图：闭合 + 脱敏
    const view = await app.inject({ method: "GET", url: `/api/review/sessions/${session.reviewSessionId}` });
    expect(view.json().session.endedAt).not.toBeNull();
    expect(view.json().session.items.every((entry: { answered: boolean }) => entry.answered)).toBe(true);
    expect(view.json().questions).toHaveLength(3);
    expect(JSON.stringify(view.json())).not.toContain("correctChoiceId");

    // 闭合后再提交 → 409 SESSION_CONFLICT
    const closed = await app.inject({
      method: "POST",
      url: `/api/review/sessions/${session.reviewSessionId}/items/${session.items[1].itemId}/attempts`,
      payload: { answer: "c-a" }
    });
    expect(closed.statusCode).toBe(409);
    expect(closed.json().code).toBe("SESSION_CONFLICT");

    // 未知会话 → 404
    const ghost = await app.inject({ method: "POST", url: "/api/review/sessions/review-ses-0000000000000000/items/x/attempts", payload: { answer: "c-a" } });
    expect(ghost.statusCode).toBe(404);
    expect(ghost.json().code).toBe("REVIEW_SESSION_NOT_FOUND");
    await app.close();
  });

  it("归属校验：跨会话提交 item → 404 REVIEW_ITEM_NOT_FOUND", async () => {
    const { app, courseId } = await makeAppAndCompleteV1("s6", true);
    const reviewSession = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-own-1", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    // 错题重练会话只含 wrong-answer 来源项；review 会话里的 reviewable 来源项不属于它
    const wrongDrill = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "rr-own-2", "Content-Type": "application/json" },
      payload: { courseId, mode: "wrong-answer" }
    });
    const reviewItems = reviewSession.json().session.items as Array<{ itemId: string; questionId: string }>;
    const foreignItem = reviewItems.find((entry) => entry.questionId.includes("extra"))!;
    const cross = await app.inject({
      method: "POST",
      url: `/api/review/sessions/${wrongDrill.json().session.reviewSessionId}/items/${foreignItem.itemId}/attempts`,
      payload: { answer: "c-a" }
    });
    expect(cross.statusCode).toBe(404);
    expect(cross.json().code).toBe("REVIEW_ITEM_NOT_FOUND");

    // 不存在的 item id → 同码 404
    const ghost = await app.inject({
      method: "POST",
      url: `/api/review/sessions/${wrongDrill.json().session.reviewSessionId}/items/review-itm-00000000000000ff/attempts`,
      payload: { answer: "c-a" }
    });
    expect(ghost.statusCode).toBe(404);
    expect(ghost.json().code).toBe("REVIEW_ITEM_NOT_FOUND");
    await app.close();
  });
});

describe("复习 API：mastery 独立端点（按 Version 聚合，裁定 §10.3）", () => {
  it("按 sourceBlueprintId 聚合掌握分布；无数据 → 空列表", async () => {
    const { app, courseId, runtimeRoot } = await makeAppAndCompleteV1("s7", true);
    const before = await app.inject({ method: "GET", url: `/api/courses/${courseId}/mastery` });
    expect(before.json()).toEqual({
      courseId,
      versions: [{ blueprintId: "v1", total: 3, mastered: 0, pending: 3, needsReview: 0 }]
    });

    // 手工推进一项到 mastered、一项到 needs-review（调度细节由 scheduler.test 覆盖）
    const queue = (await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/queue` })).json().entries as Array<{
      itemId: string;
      sourceSnapshotId: string;
    }>;
    const store = new ReviewStore(join(runtimeRoot, "review"));
    const mastered = await store.readItem(courseId, queue[0].itemId);
    const demoted = await store.readItem(courseId, queue[1].itemId);
    if (mastered === null || demoted === null) throw new Error("items missing");
    await store.saveItem({ ...mastered, status: "mastered", passStreak: 3 });
    await store.saveItem({ ...demoted, status: "needs-review", passStreak: 0 });

    const after = await app.inject({ method: "GET", url: `/api/courses/${courseId}/mastery` });
    expect(after.json().versions[0]).toEqual({ blueprintId: "v1", total: 3, mastered: 1, pending: 1, needsReview: 1 });
    await app.close();
  });
});
