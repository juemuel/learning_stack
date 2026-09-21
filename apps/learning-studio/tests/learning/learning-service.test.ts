import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { GenerationService } from "../../src/modules/generation/generation-service.js";
import { GenerationJobStore } from "../../src/modules/generation/job-store.js";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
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

async function makeHarness(): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "learn-svc-"));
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
  const generation = new GenerationService({
    syllabus: syllabusStore,
    contractStore,
    versions: versionStore,
    jobs,
    events,
    lock,
    generator: new FakeVersionGenerator(),
    strategyName: "fake-v1"
  });
  const service = new LearningService({
    syllabus: syllabusStore,
    versions: versionStore,
    learning: new LearningStore(join(root, "learning", "sessions"), join(root, "learning", "progress")),
    lock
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
