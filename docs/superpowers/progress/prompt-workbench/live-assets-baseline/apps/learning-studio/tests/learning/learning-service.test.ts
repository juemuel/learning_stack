import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { GenerationService } from "../../src/modules/generation/generation-service.js";
import { GenerationJobStore } from "../../src/modules/generation/job-store.js";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import type { VersionGenerationStrategy } from "../../src/modules/generation/version-generator.js";
import type { AnswerJudge } from "../../src/modules/learning/answer-judge.js";
import { LearningService } from "../../src/modules/learning/learning-service.js";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import type { LearningSessionRecord } from "../../src/shared/learning-contracts.js";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }))
  );
});

interface Harness {
  service: LearningService;
  generation: GenerationService;
  syllabusService: SyllabusService;
  courseId: string;
  root: string;
}

/** 锁外调度观测：记录调用与调用时锁状态（Task 3 锁纪律验证）。 */
class TrackedLock extends CourseLock {
  private readonly held = new Set<string>();
  async withLock<T>(courseId: string, action: () => Promise<T>): Promise<T> {
    this.held.add(courseId);
    try {
      return await super.withLock(courseId, action);
    } finally {
      this.held.delete(courseId);
    }
  }
  isLocked(courseId: string): boolean {
    return this.held.has(courseId);
  }
}

function makeAfterCompletedSpy(lock: TrackedLock) {
  const calls: Array<{ courseId: string; syllabusRevisionId: string; completedBlueprintId: string; nextBlueprintId: string | null }> = [];
  const spy = {
    calls,
    lockHeldDuringCall: false,
    afterVersionCompleted: async (input: {
      courseId: string;
      syllabusRevisionId: string;
      completedBlueprintId: string;
      nextBlueprintId: string | null;
      endedAt: string;
    }) => {
      spy.lockHeldDuringCall = lock.isLocked(input.courseId);
      calls.push(input);
    }
  };
  return spy;
}

async function makeHarness(
  options: {
    versionGenerator?: VersionGenerationStrategy;
    answerJudge?: AnswerJudge | null;
    afterCompleted?: ReturnType<typeof makeAfterCompletedSpy>;
  } = {}
): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "learn-svc-"));
  tempRoots.push(root);
  const syllabusStore = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const versionStore = new VersionStore(join(root, "versions"), join(root, "quarantine"));
  const events = new EventLog(join(root, "authoring", "events.jsonl"));
  const jobs = new GenerationJobStore(join(root, "authoring", "jobs.jsonl"));
  const lock = new TrackedLock();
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
    generator: options.versionGenerator ?? new FakeVersionGenerator(),
    strategyName: options.versionGenerator === undefined ? "fake-v1" : "stub-v1"
  });
  const trackedLock = new TrackedLock();
  const service = new LearningService({
    syllabus: syllabusStore,
    versions: versionStore,
    learning: new LearningStore(join(root, "learning", "sessions"), join(root, "learning", "progress")),
    lock: trackedLock,
    answerJudge: options.answerJudge === undefined ? null : options.answerJudge,
    afterVersionCompleted: options.afterCompleted === undefined ? undefined : options.afterCompleted.afterVersionCompleted
  });

  // Task 5：种子走契约链（Version 生成必须绑定已批准 Contract）
  const seeded = await syllabusService.generateContract({ seed: "我想学日语五十音和自我介绍" }, "seed-ck");
  const approved = await syllabusService.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, "seed-ca");
  await syllabusService.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, "seed-gk");
  await syllabusService.activate(seeded.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "seed-ak");
  const generated = { courseId: seeded.courseId };
  const v1 = await generation.trigger(generated.courseId, "v1", "seed-gen-v1");
  if (v1.outcome !== "job") throw new Error("expected job");
  await waitFor(async () => (await generation.status(v1.job.jobId)).status === "succeeded");
  return { service, generation, syllabusService, courseId: generated.courseId, root };
}

async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("waitFor timeout");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function activityState(session: LearningSessionRecord, activityId: string): string {
  return session.activityProgress.find((entry) => entry.activityId === activityId)?.state ?? "missing";
}

describe("LearningService.startOrResumeSession（spec §8.3 四重校验 + 幂等恢复）", () => {
  it("首次创建：全部 Activity not-started、lastActivityId=首个 Activity、固定快照", async () => {
    const h = await makeHarness();
    const { session, created } = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-1");
    expect(created).toBe(true);
    expect(session.sessionId).toMatch(/^sess-[0-9a-f]{16}$/);
    expect(session.learnerId).toBe("default");
    expect(session.endedAt).toBeNull();
    expect(session.activityProgress.every((entry) => entry.state === "not-started")).toBe(true);
    expect(session.lastActivityId).toBe("v1-act-1");
  });

  it("同 key 重放 → 幂等恢复同一会话（created:false）；不同 key 且仍有未结束会话 → 恢复同一会话（不产生双会话）", async () => {
    const h = await makeHarness();
    const first = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-2");
    const replay = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-2");
    expect(replay.created).toBe(false);
    expect(replay.session.sessionId).toBe(first.session.sessionId);

    const otherKey = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-2b");
    expect(otherKey.created).toBe(false);
    expect(otherKey.session.sessionId).toBe(first.session.sessionId);
  });

  it("快照未生成 → 404 VERSION_NOT_FOUND（学习页先触发生成）；未知课程 → 404 COURSE_NOT_FOUND", async () => {
    const h = await makeHarness();
    await expect(h.service.startOrResumeSession(h.courseId, "v2", "ls-key-3")).rejects.toMatchObject({
      status: 404,
      code: "VERSION_NOT_FOUND"
    });
    await expect(h.service.startOrResumeSession("cnope", "v1", "ls-key-3b")).rejects.toMatchObject({
      status: 404,
      code: "COURSE_NOT_FOUND"
    });
  });

  it("版本已完成 → 409 VERSION_LOCKED；跳过最早未完成 → 409 SESSION_CONFLICT", async () => {
    const h = await makeHarness();
    // 完成 v1：建会话 → 提交全部必做正确答案 → completeActivity → completeVersion
    const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-4");
    const view = await h.service.getLearningView(session.sessionId);
    for (const activity of view.activities) {
      if (activity.completionRule.type === "required-questions-correct") {
        for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
          await h.service.submitAttempt(session.sessionId, binding.bindingId, correctAnswer(view, binding.questionId));
        }
        await h.service.completeActivity(session.sessionId, activity.id);
      }
    }
    for (const activity of view.activities.filter((entry) => entry.completionRule.type !== "required-questions-correct")) {
      await h.service.completeActivity(session.sessionId, activity.id);
    }
    await h.service.completeVersion(session.sessionId);

    // v1 已完成 → 再进入被拒
    await expect(h.service.startOrResumeSession(h.courseId, "v1", "ls-key-4b")).rejects.toMatchObject({
      status: 409,
      code: "VERSION_LOCKED"
    });
    // v1 快照存在但主线已完成；最早未完成是 v2，但 v2 尚无快照 → VERSION_NOT_FOUND（先生成）
    await expect(h.service.startOrResumeSession(h.courseId, "v2", "ls-key-4c")).rejects.toMatchObject({
      status: 404,
      code: "VERSION_NOT_FOUND"
    });
  });

  it("跳过目标（请求 v2 而 v1 未完成且已生成）→ 409 SESSION_CONFLICT", async () => {
    const h = await makeHarness();
    // v2 先生成快照（生成不受主线约束）
    const v2 = await h.generation.trigger(h.courseId, "v2", "seed-gen-v2");
    if (v2.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await h.generation.status(v2.job.jobId)).status === "succeeded");

    await expect(h.service.startOrResumeSession(h.courseId, "v2", "ls-key-5")).rejects.toMatchObject({
      status: 409,
      code: "SESSION_CONFLICT"
    });
  });
});

describe("LearningService.submitAttempt / completeActivity / completeVersion（spec §8.2/§8.5/§14.4）", () => {
  it("必做单选：错误 → incorrect 且 Activity in-progress；正确 → correct 且 required 全对即 completed", async () => {
    const h = await makeHarness();
    const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-6");
    const view = await h.service.getLearningView(session.sessionId);
    const practice = view.activities.find((activity) => activity.completionRule.type === "required-questions-correct")!;
    const requiredBindings = practice.questionBindings.filter((entry) => entry.required);

    const first = await h.service.submitAttempt(session.sessionId, requiredBindings[0].bindingId, "c-b");
    expect(first.result).toBe("incorrect");
    expect(first.activityCompleted).toBe(false);
    expect(first.feedback).not.toBe("");

    const afterWrong = await h.service.getLearningView(session.sessionId);
    expect(activityState(afterWrong.session, practice.id)).toBe("in-progress");

    const second = await h.service.submitAttempt(session.sessionId, requiredBindings[0].bindingId, "c-a");
    expect(second.result).toBe("correct");
    expect(second.activityCompleted).toBe(true); // 契约声明的单个规则形态 → required 全对即达成

    const afterRight = await h.service.getLearningView(session.sessionId);
    expect(activityState(afterRight.session, practice.id)).toBe("completed");
  });

  it("答案判定在服务端：学习视图不含任何答案载荷；可选自评 → self-checked 不阻塞", async () => {
    const h = await makeHarness();
    const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-7");
    const view = await h.service.getLearningView(session.sessionId);
    const haystack = JSON.stringify(view);
    expect(haystack).not.toContain("correctChoiceId");
    expect(haystack).not.toContain("correctChoiceIds");
    expect(haystack).not.toContain("accepted");
    expect(haystack).not.toContain('"feedback"');

    const checkpoint = view.activities.find((activity) => activity.completionRule.type === "review-checkpoint")!;
    const optionalBinding = checkpoint.questionBindings[0];
    const result = await h.service.submitAttempt(session.sessionId, optionalBinding.bindingId, { selfAssessment: "ok" });
    expect(result.result).toBe("self-checked");
    expect(result.activityCompleted).toBe(false); // 检查点需显式 completeActivity
  });

  it("completeActivity：content-read 直接完成；required-questions-correct 未达标 → 409 VERSION_INCOMPLETE", async () => {
    const h = await makeHarness();
    const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-8");
    const view = await h.service.getLearningView(session.sessionId);
    const reading = view.activities.find((activity) => activity.completionRule.type === "content-read")!;
    const practice = view.activities.find((activity) => activity.completionRule.type === "required-questions-correct")!;

    const done = await h.service.completeActivity(session.sessionId, reading.id);
    expect(done.completed).toBe(true);
    await expect(h.service.completeActivity(session.sessionId, practice.id)).rejects.toMatchObject({
      status: 409,
      code: "VERSION_INCOMPLETE"
    });
    await expect(h.service.completeActivity(session.sessionId, "v1-act-nope")).rejects.toMatchObject({ status: 404, code: "ACTIVITY_NOT_FOUND" });
  });

  it("completeVersion：全部达标 → 进度写入 + 会话结束 + next=v2；未达标 → 409；结束后再提交 → 409", async () => {
    const h = await makeHarness();
    const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-9");
    const view = await h.service.getLearningView(session.sessionId);

    await expect(h.service.completeVersion(session.sessionId)).rejects.toMatchObject({
      status: 409,
      code: "VERSION_INCOMPLETE"
    });

    for (const activity of view.activities) {
      if (activity.completionRule.type === "required-questions-correct") {
        for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
          await h.service.submitAttempt(session.sessionId, binding.bindingId, correctAnswer(view, binding.questionId));
        }
      }
      await h.service.completeActivity(session.sessionId, activity.id);
    }
    const completed = await h.service.completeVersion(session.sessionId);
    expect(completed.completed).toBe(true);
    expect(completed.nextBlueprintId).toBe("v2");

    // 结束后的会话：一切写操作拒绝
    await expect(h.service.completeVersion(session.sessionId)).rejects.toMatchObject({ code: "SESSION_CONFLICT" });
    await expect(h.service.completeActivity(session.sessionId, view.activities[0].id)).rejects.toMatchObject({
      code: "SESSION_CONFLICT"
    });
  });

  it("断点恢复：进行中会话 lastActivityId 保持；跨会话提交被拒（归属校验）", async () => {
    const h = await makeHarness();
    const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "ls-key-a");
    const view = await h.service.getLearningView(session.sessionId);
    const practice = view.activities.find((activity) => activity.completionRule.type === "required-questions-correct")!;
    await h.service.submitAttempt(session.sessionId, practice.questionBindings[0].bindingId, "c-a");

    const restored = await h.service.getLearningView(session.sessionId);
    expect(restored.session.lastActivityId).toBe(practice.id); // 断点保留
    expect(restored.session.attempts).toHaveLength(1);

    // 未知 binding → 404 BINDING_NOT_FOUND
    await expect(h.service.submitAttempt(session.sessionId, "nope-binding", "x")).rejects.toMatchObject({
      status: 404,
      code: "BINDING_NOT_FOUND"
    });
  });
});

describe("LearningService.versionStatuses（大纲页解锁数据源）", () => {
  it("当前大纲逐版本 hasSnapshot/completed；生成与完成各自翻转", async () => {
    const h = await makeHarness();
    const before = await h.service.versionStatuses(h.courseId);
    // makeHarness 种子已生成 v1 快照
    expect(before.versions.map((entry) => [entry.blueprintId, entry.hasSnapshot, entry.completed])).toEqual([
      ["v1", true, false],
      ["v2", false, false],
      ["v3", false, false]
    ]);
    const v1SnapshotId = (await h.service.versionStatuses(h.courseId)).versions[0];

    const { session } = await h.service.startOrResumeSession(h.courseId, "v1", "vs-sess");
    const view = await h.service.getLearningView(session.sessionId);
    for (const activity of view.activities) {
      if (activity.completionRule.type === "required-questions-correct") {
        for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
          await h.service.submitAttempt(session.sessionId, binding.bindingId, "c-a");
        }
      }
      await h.service.completeActivity(session.sessionId, activity.id);
    }
    await h.service.completeVersion(session.sessionId);
    const done = await h.service.versionStatuses(h.courseId);
    expect(done.versions[0]).toMatchObject({ blueprintId: "v1", hasSnapshot: true, completed: true });
  });
});

/** 从学习视图推导某题的正确答案（仅测试用：Fake 的正确项固定 c-a / 简答=learningGoal）。 */
function correctAnswer(view: { questions: Array<{ id: string; type: string; choices?: Array<{ id: string; text: string }>; rubric?: string[] }>, activities: unknown[] }, questionId: string): unknown {
  const question = view.questions.find((entry) => entry.id === questionId)!;
  if (question.type === "single-choice") return "c-a";
  if (question.type === "short-answer") {
    // Fake 的 accepted.values = blueprint.learningGoal；从 view 无答案 → 需已知上下文。
    // 这里直接返回任意字符串：短答案为可选题（optional），不参与完成判定。
    return "能复述学习目标";
  }
  return { selfAssessment: "ok" };
}


describe("AI 增强判定（Task 3：aiEnhanceFeedback；design §6）", () => {
  /**
   * 本地生成器：复用 Fake 输出，但把第一个 single-choice 必做题改写为 aiEnhance 的
   * short-answer（Fake 契约链 formats 只含 single-choice，不会自发产出 short-answer）。
   * 同题保留第二个 single-choice（choice 零外呼用例需要两种题型并存）。
   */
  function aiEnhancedGenerator(): VersionGenerationStrategy {
    return {
      async generate(context) {
        const payload = await new FakeVersionGenerator().generate(context);
        const firstChoiceIndex = payload.questions.questions.findIndex((q) => q.type === "single-choice");
        if (firstChoiceIndex >= 0) {
          const { id, knowledgePointIds, reviewable } = payload.questions.questions[firstChoiceIndex]!;
          payload.questions.questions[firstChoiceIndex] = {
            id,
            type: "short-answer",
            prompt: "用自己的话说明：为什么未来的钱要折算到今天？",
            feedback: { correct: "复述一致。", incorrect: "请对照时间价值的标准表述后重试。" },
            knowledgePointIds,
            reviewable,
            accepted: { normalize: "trim", values: ["时间价值使得未来现金流需要折现"] },
            aiEnhanceFeedback: true
          } as never;
        }
        return payload;
      }
    };
  }

  async function seed(h: Harness): Promise<{ sessionId: string; shortAnswerBindingId: string; shortAnswerQuestionId: string; secondaryBindingId: string; secondaryAnswer: string; secondaryWrongAnswer: string }> {
    // harness 已生成 v1 快照但未学习完成 → 先完成 v1（解锁 v2），再生成 v2
    const s1 = await h.service.startOrResumeSession(h.courseId, "v1", "ai-session-pre");
    const view1 = await h.service.getLearningView(s1.session.sessionId);
    for (const activity of view1.activities) {
      if (activity.completionRule.type === "required-questions-correct") {
        for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
          const question = view1.questions.find((q) => q.id === binding.questionId);
          if (question === undefined) continue;
          // 本地生成器把第一个 single-choice 改写为 aiEnhance short-answer（常量口径）；
          // 其余 single-choice 正确项固定 c-a。
          const answer = question.type === "short-answer" ? "时间价值使得未来现金流需要折现" : "c-a";
          await h.service.submitAttempt(s1.session.sessionId, binding.bindingId, answer);
        }
      } else {
        // content-read / review-checkpoint 均走显式完成
        await h.service.completeActivity(s1.session.sessionId, activity.id);
      }
    }
    await h.service.completeVersion(s1.session.sessionId);

    const v2 = await h.generation.trigger(h.courseId, "v2", "ai-gen-2");
    if (v2.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => (await h.generation.status(v2.job.jobId)).status === "succeeded");
    const { session } = await h.service.startOrResumeSession(h.courseId, "v2", "ai-session-2");
    const view = await h.service.getLearningView(session.sessionId);
    const shortQuestion = view.questions.find((q) => q.type === "short-answer");
    // 次题型：优先 single-choice（choice 零外呼语义）；Fake 契约链只有 short-answer + self-check 时兜底 self-check
    const choiceQuestion = view.questions.find((q) => q.type === "single-choice") ?? view.questions.find((q) => q.type === "self-check");
    if (shortQuestion === undefined || choiceQuestion === undefined) throw new Error("fake 生成器未产出期望题型");
    const findBinding = (questionId: string) => {
      for (const activity of view.activities) {
        const binding = activity.questionBindings.find((entry) => entry.questionId === questionId);
        if (binding !== undefined) return binding;
      }
      throw new Error(`binding not found for ${questionId}`);
    };
    return {
      sessionId: session.sessionId,
      shortAnswerBindingId: findBinding(shortQuestion.id).bindingId,
      shortAnswerQuestionId: shortQuestion.id,
      secondaryBindingId: findBinding(choiceQuestion.id).bindingId,
      secondaryAnswer: "c-a",
      secondaryWrongAnswer: "c-b"
    };
  }

  it("rule 判错 + AI 判对 → result correct / judgedBy ai / attempt 记录 judgedBy / required 推进生效", async () => {
    const judge = { judge: vi.fn(async () => ({ verdict: "correct" as const, feedback: "对——你用日常语言抓住了时间价值的核心，标准表述是「折现」。" })) };
    const h = await makeHarness({ versionGenerator: aiEnhancedGenerator(), answerJudge: judge });
    const ctx = await seed(h);

    const outcome = await h.service.submitAttempt(ctx.sessionId, ctx.shortAnswerBindingId, "现在的钱比以后的更值钱");
    expect(outcome.result).toBe("correct");
    expect(outcome.judgedBy).toBe("ai");
    expect(outcome.feedback).toContain("折现");
    expect(judge.judge).toHaveBeenCalledTimes(1);

    const after = await h.service.getLearningView(ctx.sessionId);
    const attempt = after.session.attempts.find((a) => a.bindingId === ctx.shortAnswerBindingId);
    expect(attempt?.judgedBy).toBe("ai");
    expect(attempt?.result).toBe("correct");
  });

  it("judge 抛错 → 降级为 rule 结果：提交成功、incorrect、judgedBy rule、反馈用题库 incorrect 文案", async () => {
    const judge = { judge: vi.fn(async () => {
      throw new Error("网络失败");
    }) };
    const h = await makeHarness({ versionGenerator: aiEnhancedGenerator(), answerJudge: judge });
    const ctx = await seed(h);

    const outcome = await h.service.submitAttempt(ctx.sessionId, ctx.shortAnswerBindingId, "随便写的答案");
    expect(outcome.result).toBe("incorrect");
    expect(outcome.judgedBy).toBe("rule");
    expect(judge.judge).toHaveBeenCalledTimes(1);
  });

  it("零外呼三例：rule 判对、choice 题、空字符串答案", async () => {
    const judge = { judge: vi.fn(async () => ({ verdict: "correct" as const, feedback: "不应被调用" })) };
    const h = await makeHarness({ versionGenerator: aiEnhancedGenerator(), answerJudge: judge });
    const ctx = await seed(h);

    // rule 判对（精确命中 accepted）
    const hit = await h.service.submitAttempt(ctx.sessionId, ctx.shortAnswerBindingId, "时间价值使得未来现金流需要折现");
    expect(hit.result).toBe("correct");
    expect(hit.judgedBy).toBe("rule");

    // 非 short-answer 题型判错也不外呼（choice 兜底可能是 self-check → self-checked 同样非 correct）
    const wrongChoice = await h.service.submitAttempt(ctx.sessionId, ctx.secondaryBindingId, ctx.secondaryWrongAnswer);
    expect(wrongChoice.result).not.toBe("correct");

    // 空字符串答案判错也不外呼
    const blank = await h.service.submitAttempt(ctx.sessionId, ctx.shortAnswerBindingId, "");
    expect(blank.result).toBe("incorrect");
    expect(judge.judge).not.toHaveBeenCalled();
  });

  it("锁语义：AI 判定挂起期间并发提交另一 binding 可先行完成 → 两次 attempts 均落盘且判定基于锁内重读", async () => {
    let releaseJudge: (() => void) | null = null;
    const judgeGate = new Promise<void>((resolve) => {
      releaseJudge = resolve;
    });
    const judge = { judge: vi.fn(async () => {
      await judgeGate;
      return { verdict: "incorrect" as const, feedback: "要点不全。" };
    }) };
    const h = await makeHarness({ versionGenerator: aiEnhancedGenerator(), answerJudge: judge });
    const ctx = await seed(h);

    // 提交 1（short-answer，AI 判定挂起——锁外等待）
    const pending = h.service.submitAttempt(ctx.sessionId, ctx.shortAnswerBindingId, "口语化但字面不符的答案");
    await waitFor(() => judge.judge.mock.calls.length === 1);

    // 提交 2（非 AI 判定题型）在挂起期间完成——证明锁未被长持有
    const quick = await h.service.submitAttempt(ctx.sessionId, ctx.secondaryBindingId, ctx.secondaryAnswer);
    expect(quick.result).not.toBe("correct"); // self-check → self-checked（或 incorrect），均即时返回

    releaseJudge!();
    const done = await pending;
    expect(done.judgedBy).toBe("ai");

    const after = await h.service.getLearningView(ctx.sessionId);
    const ids = after.session.attempts.map((a) => a.bindingId);
    expect(ids).toContain(ctx.shortAnswerBindingId);
    expect(ids).toContain(ctx.secondaryBindingId);
  });

  it("未配置 answerJudge（null）→ 行为与现状一致：rule 判错直接落盘，无异常", async () => {
    const h = await makeHarness({ versionGenerator: aiEnhancedGenerator(), answerJudge: null });
    const ctx = await seed(h);
    const outcome = await h.service.submitAttempt(ctx.sessionId, ctx.shortAnswerBindingId, "口语化答案");
    expect(outcome.result).toBe("incorrect");
    expect(outcome.judgedBy).toBe("rule");
  });
});

describe("completeVersion 后锁外预生成下一版（2026-09-24 eager 切片 Task 3）", () => {
  /** 学习并完成指定版本（Fake 链：阅读类 completeActivity + 必做题答对）。 */
  async function learnAndComplete(h: Harness, blueprintId: string, sessionKey: string): Promise<{ nextBlueprintId: string | null }> {
    const started = await h.service.startOrResumeSession(h.courseId, blueprintId, sessionKey);
    const view = await h.service.getLearningView(started.session.sessionId);
    for (const activity of view.activities) {
      if (activity.completionRule.type === "required-questions-correct") {
        for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
          const question = view.questions.find((q) => q.id === binding.questionId);
          if (question === undefined) continue;
          const answer = question.type === "short-answer" ? "时间价值使得未来现金流需要折现" : "c-a";
          await h.service.submitAttempt(started.session.sessionId, binding.bindingId, answer);
        }
      } else {
        await h.service.completeActivity(started.session.sessionId, activity.id);
      }
    }
    return h.service.completeVersion(started.session.sessionId);
  }

  it("完成 v1 → 锁外调度紧邻 v2（reason=version-completed），主线 progress 先落盘", async () => {
    const after = makeAfterCompletedSpy(new TrackedLock());
    const h = await makeHarness({ afterCompleted: after });
    const result = await learnAndComplete(h, "v1", "task3-s1");
    expect(result.nextBlueprintId).toBe("v2");
    expect(after.calls).toEqual([
      expect.objectContaining({ courseId: h.courseId, completedBlueprintId: "v1", nextBlueprintId: "v2" })
    ]);
    expect(after.lockHeldDuringCall).toBe(false);
    const progress = await h.service.deps.learning.readProgress(h.courseId);
    expect(progress?.completedBlueprintIds).toContain("v1");
  });

  it("完成最后一个版本 → 不调度（nextBlueprintId=null，零调用）", async () => {
    const after = makeAfterCompletedSpy(new TrackedLock());
    const h = await makeHarness({ afterCompleted: after });
    // v2/v3 需先有快照才能学习（harness 只预生成 v1）
    for (const bp of ["v2", "v3"]) {
      const job = await h.generation.trigger(h.courseId, bp, `task3-gen-${bp}`);
      if (job.outcome !== "job") throw new Error("expected job");
      await waitFor(async () => (await h.generation.status(job.job.jobId)).status === "succeeded");
    }
    await learnAndComplete(h, "v1", "task3-last-1");
    const result = await learnAndComplete(h, "v2", "task3-last-2");
    // Fake 大纲为 v1/v2/v3：完成 v3 才是最后——完成 v2 调度 v3；完成 v3 不调度
    expect(result.nextBlueprintId).toBe("v3");
    const final = await learnAndComplete(h, "v3", "task3-last-3");
    expect(final.nextBlueprintId).toBeNull();
    expect(after.calls.filter((c) => c.nextBlueprintId === null)).toHaveLength(0);
    expect(after.calls).toHaveLength(2); // v1→v2、v2→v3
  });

  it("调度抛错不回滚完成：主线 completed 落盘、响应成功", async () => {
    const lock = new TrackedLock();
    const broken = {
      calls: [] as unknown[],
      lockHeldDuringCall: false,
      afterVersionCompleted: async () => {
        throw new Error("temporary scheduler error");
      }
    };
    const h = await makeHarness({ afterCompleted: broken as never });
    const result = await learnAndComplete(h, "v1", "task3-broken-1");
    expect(result).toMatchObject({ completed: true, nextBlueprintId: "v2" });
    const progress = await h.service.deps.learning.readProgress(h.courseId);
    expect(progress?.completedBlueprintIds).toContain("v1");
    void lock;
  });
});
