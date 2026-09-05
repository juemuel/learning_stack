import { createHash } from "node:crypto";
import type { AuthoringErrorCode } from "../../shared/api-contracts.js";
import type {
  CourseProgressRecord,
  LearningAttemptRecord,
  LearningSessionRecord
} from "../../shared/learning-contracts.js";
import type { Question, QuestionSet, VersionSnapshotContent } from "../../shared/version-contracts.js";
import type { TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import { newAttemptId, newSessionId } from "./ids.js";
import type { LearningStore } from "./learning-store.js";
import type { SyllabusStore } from "../syllabus/syllabus-store.js";
import type { VersionStore } from "../generation/version-store.js";

/** MVP 单学习者（裁定 1）。 */
const LEARNER_ID = "default";

export interface LearningServiceDeps {
  syllabus: SyllabusStore;
  versions: VersionStore;
  learning: LearningStore;
  lock: CourseLock;
}

export interface StartSessionResult {
  session: LearningSessionRecord;
  created: boolean;
}

export interface AttemptOutcome {
  result: "correct" | "incorrect" | "self-checked" | "recalled";
  feedback: string;
  activityCompleted: boolean;
}

export interface CompleteActivityResult {
  activityId: string;
  completed: true;
}

export interface CompleteVersionResult {
  completed: true;
  endedAt: string;
  nextBlueprintId: string | null;
}

/** 学习视图：脱敏题目 = 允许清单字段（判定载荷与反馈永不外发，spec §14.4）。 */
export interface SanitizedQuestion {
  id: string;
  type: string;
  prompt: string;
  knowledgePointIds: string[];
  reviewable: boolean;
  choices?: Array<{ id: string; text: string }>;
  rubric?: string[];
  hints?: string[];
}

export interface LearningView {
  session: LearningSessionRecord;
  activities: VersionSnapshotContent["activities"];
  questions: SanitizedQuestion[];
}

function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function lastActivityProgress(session: LearningSessionRecord, activityId: string) {
  return session.activityProgress.find((item) => item.activityId === activityId);
}

function emptyProgress(courseId: string, syllabusRevisionId: string): CourseProgressRecord {
  return { courseId, syllabusRevisionId, completedBlueprintIds: [], completedAt: {}, updatedAt: new Date().toISOString() };
}

/** 服务端判定（spec §7.4/§14.4）：rule 题确定性判定；self-check/recall 自评不判对错。 */
function judgeAnswer(question: Question, answer: unknown): AttemptOutcome["result"] {
  switch (question.type) {
    case "single-choice":
      return answer === question.correctChoiceId ? "correct" : "incorrect";
    case "multiple-choice": {
      const submitted = Array.isArray(answer) ? (answer as unknown[]).map(String).sort() : [];
      const expected = [...question.correctChoiceIds].sort();
      return submitted.length === expected.length && submitted.every((value, index) => value === expected[index])
        ? "correct"
        : "incorrect";
    }
    case "short-answer": {
      if (typeof answer !== "string") return "incorrect";
      const normalize = (value: string): string => {
        if (question.accepted.normalize === "trim") return value.trim();
        if (question.accepted.normalize === "trim-lower") return value.trim().toLowerCase();
        return value;
      };
      return question.accepted.values.some((value) => normalize(value) === normalize(answer)) ? "correct" : "incorrect";
    }
    case "self-check":
      return "self-checked";
    case "recall-prompt":
      return "recalled";
  }
}

/** 学习端脱敏题目（spec §14.4）：feedback 与判定载荷（正确答案/accepted）只留服务端。 */
function sanitizeQuestion(question: Question): SanitizedQuestion {
  const base: SanitizedQuestion = {
    id: question.id,
    type: question.type,
    prompt: question.prompt,
    knowledgePointIds: question.knowledgePointIds,
    reviewable: question.reviewable
  };
  if (question.type === "single-choice" || question.type === "multiple-choice") {
    return { ...base, choices: question.choices };
  }
  if (question.type === "self-check") return { ...base, rubric: question.rubric };
  if (question.type === "recall-prompt") return { ...base, hints: question.hints };
  return base; // short-answer：accepted 与 aiEnhanceFeedback 均不外发
}

/**
 * 学习会话编排（spec §8；设计包 B.5）：创建四重校验（快照属当前大纲/最早未完成/未
 * completed/至多一个未结束会话——锁内 findOpenSession + 幂等键，裁定 1 SQLite 延后）；
 * attempt 判定全在服务端；Version 完成 = 全部 Activity 达标（服务端推导）→ 写主线进度
 * 并结束会话；已完成版本仅复习/历史入口（MVP 拒绝重入）。
 */
export class LearningService {
  constructor(readonly deps: LearningServiceDeps) {}

  async startOrResumeSession(courseId: string, blueprintId: string, idempotencyKey: string): Promise<StartSessionResult> {
    return this.deps.lock.withLock(courseId, async () => {
      const { pointer, blueprints } = await this.requireCurrentRevision(courseId);
      const syllabusRevisionId = pointer.syllabusRevisionId!;
      const blueprintExists = blueprints.some((entry) => entry.id === blueprintId);
      if (!blueprintExists) throw new AuthoringError(404, "VERSION_NOT_FOUND", `当前大纲中不存在版本 ${blueprintId}`);

      if (!(await this.deps.versions.hasSnapshotAt(courseId, syllabusRevisionId, blueprintId))) {
        throw new AuthoringError(404, "VERSION_NOT_FOUND", "该版本尚未生成内容；请先触发生成");
      }
      const snapshots = await this.deps.versions.listSnapshots(courseId, syllabusRevisionId, blueprintId);
      const snapshotId = snapshots[snapshots.length - 1]!;
      const snapshot = await this.deps.versions.readSnapshot(courseId, syllabusRevisionId, blueprintId, snapshotId);
      if (snapshot === null) throw new AuthoringError(404, "VERSION_NOT_FOUND", "快照不可读（完整性失败）");
      if (snapshot.manifest.metadata.syllabusRevisionId !== syllabusRevisionId) {
        throw new AuthoringError(409, "SYLLABUS_CHANGED");
      }

      const progress = (await this.deps.learning.readProgress(courseId)) ?? emptyProgress(courseId, syllabusRevisionId);
      if (progress.completedBlueprintIds.includes(blueprintId)) {
        throw new AuthoringError(409, "VERSION_LOCKED", "该版本已完成，仅复习/历史入口（MVP 未提供）");
      }
      const earliestIncomplete = blueprints.find((entry) => !progress.completedBlueprintIds.includes(entry.id));
      if (earliestIncomplete !== undefined && earliestIncomplete.id !== blueprintId) {
        throw new AuthoringError(409, "SESSION_CONFLICT", `仅可开始最早未完成版本 ${earliestIncomplete.id}`);
      }

      // 幂等恢复：同 (学习者, snapshot, mainline) 的未结束会话直接返回（不产生双会话，spec §8.3）
      const open = await this.deps.learning.findOpenSession(courseId, snapshotId);
      if (open !== null) return { session: open, created: false };

      const record: LearningSessionRecord = {
        sessionId: newSessionId(),
        courseId,
        syllabusRevisionId,
        blueprintId,
        snapshotId,
        learnerId: LEARNER_ID,
        key: idempotencyKey,
        requestHash: hashRequest({ courseId, blueprintId }),
        lastActivityId: snapshot.content.activities[0]?.id ?? "",
        activityProgress: snapshot.content.activities.map((activity) => ({ activityId: activity.id, state: "not-started" as const })),
        attempts: [],
        startedAt: new Date().toISOString(),
        endedAt: null
      };
      await this.deps.learning.saveSession(record);
      return { session: record, created: true };
    });
  }

  /** 学习视图：快照内容 + 脱敏题目（spec §14.4）。 */
  async getLearningView(sessionId: string): Promise<LearningView> {
    const { session, snapshot } = await this.loadSessionWithSnapshot(sessionId);
    return { session, activities: snapshot.content.activities, questions: snapshot.questions.questions.map(sanitizeQuestion) };
  }

  /** 提交答案：服务端判定；required 全对 → 该 Activity 自动完成（spec §7.2）。 */
  async submitAttempt(sessionId: string, bindingId: string, answer: unknown): Promise<AttemptOutcome> {
    return this.deps.lock.withLock(await this.courseIdOfSession(sessionId), async () => {
      const { session, snapshot } = await this.loadSessionWithSnapshot(sessionId);
      this.requireOpen(session);
      const located = this.locateBinding(snapshot.content.activities, snapshot.questions.questions, bindingId);

      const result = judgeAnswer(located.question, answer);
      const record: LearningAttemptRecord = {
        attemptId: newAttemptId(),
        bindingId,
        questionId: located.question.id,
        activityId: located.activity.id,
        result,
        submittedAt: new Date().toISOString()
      };
      session.attempts.push(record);
      session.lastActivityId = located.activity.id;

      // 已开始作答 → in-progress（spec §8.1）；correct+required 全对时再推进 completed
      const progressEntry = session.activityProgress.find((item) => item.activityId === located.activity.id);
      if (progressEntry !== undefined && progressEntry.state === "not-started") progressEntry.state = "in-progress";

      let activityCompleted = false;
      if (result === "correct" && located.required) {
        const allRequiredCorrect = located.activity.questionBindings
          .filter((entry) => entry.required)
          .every((entry) => session.attempts.some((item) => item.bindingId === entry.bindingId && item.result === "correct"));
        if (allRequiredCorrect) {
          this.markActivityCompleted(session, located.activity.id);
          activityCompleted = true;
        }
      }
      await this.deps.learning.saveSession(session);

      const feedback =
        located.question.type === "self-check" || located.question.type === "recall-prompt"
          ? ""
          : result === "correct"
            ? located.question.feedback.correct
            : located.question.feedback.incorrect;
      return { result, feedback, activityCompleted };
    });
  }

  /** 显式完成 Activity：阅读/检查点直接达成；题目型需 required 全对（服务端推导，未达标 409）。 */
  async completeActivity(sessionId: string, activityId: string): Promise<CompleteActivityResult> {
    return this.deps.lock.withLock(await this.courseIdOfSession(sessionId), async () => {
      const { session, snapshot } = await this.loadSessionWithSnapshot(sessionId);
      this.requireOpen(session);
      const activity = snapshot.content.activities.find((entry) => entry.id === activityId);
      if (activity === undefined) throw new AuthoringError(404, "ACTIVITY_NOT_FOUND", `快照中不存在 Activity ${activityId}`);

      if (activity.completionRule.type === "required-questions-correct") {
        const requiredBindings = activity.questionBindings.filter((entry) => entry.required);
        const satisfied =
          requiredBindings.length > 0 &&
          requiredBindings.every((entry) =>
            session.attempts.some((item) => item.bindingId === entry.bindingId && item.result === "correct")
          );
        if (!satisfied) throw new AuthoringError(409, "VERSION_INCOMPLETE", `Activity ${activityId} 的必做题尚未全部答对`);
      }
      this.markActivityCompleted(session, activityId);
      await this.deps.learning.saveSession(session);
      return { activityId, completed: true as const };
    });
  }

  /** 完成版本（spec §8.2）：全部 Activity 达标由服务端推导；写进度、结束会话、解锁下一版本。 */
  async completeVersion(sessionId: string): Promise<CompleteVersionResult> {
    return this.deps.lock.withLock(await this.courseIdOfSession(sessionId), async () => {
      const { session } = await this.loadSessionWithSnapshot(sessionId);
      this.requireOpen(session);

      const pending = session.activityProgress.filter((entry) => entry.state !== "completed");
      if (pending.length > 0) {
        throw new AuthoringError(409, "VERSION_INCOMPLETE", `尚有 ${pending.length} 个 Activity 未达成`);
      }

      const progress =
        (await this.deps.learning.readProgress(session.courseId)) ?? emptyProgress(session.courseId, session.syllabusRevisionId);
      if (!progress.completedBlueprintIds.includes(session.blueprintId)) {
        progress.completedBlueprintIds.push(session.blueprintId);
      }
      const now = new Date().toISOString();
      progress.completedAt[session.blueprintId] = now;
      progress.updatedAt = now;
      await this.deps.learning.saveProgress(progress);

      session.endedAt = now;
      await this.deps.learning.saveSession(session);

      const { blueprints } = await this.requireCurrentRevision(session.courseId);
      const index = blueprints.findIndex((entry) => entry.id === session.blueprintId);
      const next = index >= 0 && index + 1 < blueprints.length ? blueprints[index + 1] : null;
      return { completed: true as const, endedAt: now, nextBlueprintId: next?.id ?? null };
    });
  }

  /** 当前大纲逐版本状态（大纲页「开始/继续/已完成」解锁数据源；S-B 设计包 C.1/裁定 3）。 */
  async versionStatuses(courseId: string): Promise<{
    courseId: string;
    syllabusRevisionId: string;
    versions: Array<{ blueprintId: string; title: string; hasSnapshot: boolean; completed: boolean }>;
  }> {
    const { pointer, blueprints } = await this.requireCurrentRevision(courseId);
    const syllabusRevisionId = pointer.syllabusRevisionId!;
    const progress = (await this.deps.learning.readProgress(courseId)) ?? emptyProgress(courseId, syllabusRevisionId);
    const versions = await Promise.all(
      blueprints.map(async (blueprint) => ({
        blueprintId: blueprint.id,
        title: blueprint.title,
        hasSnapshot: await this.deps.versions.hasSnapshotAt(courseId, syllabusRevisionId, blueprint.id),
        completed: progress.completedBlueprintIds.includes(blueprint.id)
      }))
    );
    return { courseId, syllabusRevisionId, versions };
  }

  // ---- 私有 helper ----

  private requireOpen(session: LearningSessionRecord): void {
    if (session.endedAt !== null) throw new AuthoringError(409, "SESSION_CONFLICT", "会话已结束");
  }

  private async requireCurrentRevision(courseId: string): Promise<{
    pointer: { syllabusRevisionId: string | null; revisionNumber: number | null };
    blueprints: VersionBlueprint[];
  }> {
    const course = await this.deps.syllabus.readCourse(courseId);
    if (course === null) throw new AuthoringError(404, "COURSE_NOT_FOUND");
    const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
    if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) {
      throw new AuthoringError(404, "VERSION_NOT_FOUND", "课程尚无已激活大纲，没有可学习的版本");
    }
    const revision = await this.deps.syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
    if (revision === null) throw new AuthoringError(404, "COURSE_NOT_FOUND", "大纲指针悬空（完整性失败）");
    return { pointer, blueprints: revision.content.versionBlueprints };
  }

  private markActivityCompleted(session: LearningSessionRecord, activityId: string): void {
    const entry = session.activityProgress.find((item) => item.activityId === activityId);
    if (entry === undefined) throw new AuthoringError(404, "ACTIVITY_NOT_FOUND", `会话进度中不存在 Activity ${activityId}`);
    entry.state = "completed";
    session.lastActivityId = activityId;
  }

  private locateBinding(
    activities: VersionSnapshotContent["activities"],
    questions: QuestionSet["questions"],
    bindingId: string
  ): { activity: VersionSnapshotContent["activities"][number]; required: boolean; question: Question } {
    for (const activity of activities) {
      const binding = activity.questionBindings.find((entry) => entry.bindingId === bindingId);
      if (binding === undefined) continue;
      const question = questions.find((entry) => entry.id === binding.questionId);
      if (question === undefined) throw new AuthoringError(404, "BINDING_NOT_FOUND", `题目缺失：${binding.questionId}`);
      return { activity, required: binding.required, question };
    }
    throw new AuthoringError(404, "BINDING_NOT_FOUND", `本会话快照中不存在绑定 ${bindingId}`);
  }

  private async loadSessionWithSnapshot(sessionId: string): Promise<{
    session: LearningSessionRecord;
    snapshot: { content: VersionSnapshotContent; questions: QuestionSet };
  }> {
    const session = await this.deps.learning.readSession(sessionId);
    if (session === null) throw new AuthoringError(404, "SESSION_NOT_FOUND");
    const snapshot = await this.deps.versions.readSnapshot(session.courseId, session.syllabusRevisionId, session.blueprintId, session.snapshotId);
    if (snapshot === null) throw new AuthoringError(404, "SESSION_NOT_FOUND", "会话引用的快照不可读");
    return { session, snapshot };
  }

  private async courseIdOfSession(sessionId: string): Promise<string> {
    const session = await this.deps.learning.readSession(sessionId);
    if (session === null) throw new AuthoringError(404, "SESSION_NOT_FOUND");
    return session.courseId;
  }
}
