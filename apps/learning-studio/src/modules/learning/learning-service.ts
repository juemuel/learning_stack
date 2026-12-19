import type { AdaptiveLearningService } from "../adaptive/adaptive-learning-service.js";
import type { CompletedVersionDetails, CourseCatalog, LearningStartResult } from "../../shared/api-contracts.js";
import { createHash } from "node:crypto";
import type { AuthoringErrorCode } from "../../shared/api-contracts.js";
import type {
  CourseProgressRecord,
  LearningAttemptRecord,
  LearningSessionRecord
} from "../../shared/learning-contracts.js";
import type { Question, QuestionSet, VersionSnapshotContent, VersionSnapshotManifest } from "../../shared/version-contracts.js";
import type { TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import { judgeAnswer, sanitizeQuestion, type SanitizedQuestion } from "../../shared/question-judging.js";
import type { AnswerJudge, AnswerJudgeVerdict } from "./answer-judge.js";
import { newAttemptId, newSessionId } from "./ids.js";
import { buildLearningEvidence } from "./learning-evidence.js";
import type { LearningStore } from "./learning-store.js";
import type { SyllabusStore } from "../syllabus/syllabus-store.js";
import type { VersionStore } from "../generation/version-store.js";

/** MVP 单学习者（裁定 1）。 */
const LEARNER_ID = "default";

export interface LearningServiceDeps {
  adaptive?: AdaptiveLearningService;
  syllabus: SyllabusStore;
  versions: VersionStore;
  learning: LearningStore;
  lock: CourseLock;
  /** 可选 AI 简答题语义判定（design 2026-09-22 §6）：null/缺省 = 一律 rule 判定（现状行为）。 */
  answerJudge?: AnswerJudge | null;
  /** 逐版本生成状态查询（design 2026-09-24 §5）：注入 scheduler 的 generationStatusForVersion；
   * 缺省 = 无状态（版本列表不带生成态，旧测试/装配兼容）。 */
  generationStatusFor?: (
    courseId: string,
    syllabusRevisionId: string,
    blueprintId: string
  ) => Promise<{ status: string; jobId?: string; snapshotId?: string; errorCode?: string }>;
  /**
   * Version 完成后的锁外调度 seam（design 2026-09-24 §4）：completeVersion 的课程锁
   * 释放后调用（预生成紧邻下一版）；异常只记日志，不回滚主线完成。实现方内部不得
   * 再进入任何锁（CourseLock 非重入）。
   */
  afterVersionCompleted?: (input: {
    courseId: string;
    syllabusRevisionId: string;
    completedBlueprintId: string;
    nextBlueprintId: string | null;
    endedAt: string;
  }) => Promise<void>;
  /**
   * S-D：Version 完成钩子（复习项创建）。在 completeVersion 课程锁内、进度与会话落盘后
   * 调用；失败只记日志不回滚主线（spec §4：rebuild 标记留存，启动恢复补齐）。
   * 实现方内部不得再进入任何锁（CourseLock 非重入）。
   */
  onVersionCompleted?: (courseId: string, session: LearningSessionRecord) => Promise<void>;
}

export interface StartSessionResult {
  session: LearningSessionRecord;
  created: boolean;
}

export interface AttemptOutcome {
  result: "correct" | "incorrect" | "self-checked" | "recalled";
  feedback: string;
  activityCompleted: boolean;
  /** 判定来源（design §6.3）：仅 ai 时标注（rule = 缺省语义）。 */
  judgedBy?: "rule" | "ai";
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

/** 脱敏题目类型自共享判定模块导出（S-D Task 1 抽取；导出面保持兼容）。 */
export type { SanitizedQuestion } from "../../shared/question-judging.js";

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

/**
 * 学习会话编排（spec §8；设计包 B.5）：创建四重校验（快照属当前大纲/最早未完成/未
 * completed/至多一个未结束会话——锁内 findOpenSession + 幂等键，裁定 1 SQLite 延后）；
 * attempt 判定全在服务端；Version 完成 = 全部 Activity 达标（服务端推导）→ 写主线进度
 * 并结束会话；已完成版本仅复习/历史入口（MVP 拒绝重入）。
 */
export class LearningService {
  constructor(readonly deps: LearningServiceDeps) {}

  /** Read actual completed content; never creates a session or schedules generation. */
  async getCompletedVersionDetails(courseId: string, blueprintId: string, catalog?: CourseCatalog): Promise<CompletedVersionDetails> {
    const { pointer, blueprints } = await this.requireCurrentRevision(courseId);
    const syllabusRevisionId = pointer.syllabusRevisionId!;
    const blueprint = blueprints.find(entry => entry.id === blueprintId);
    if (!blueprint) throw new AuthoringError(404, "VERSION_NOT_FOUND");
    const progress = await this.deps.learning.readProgress(courseId);
    if (progress && (progress.courseId !== courseId || progress.syllabusRevisionId !== syllabusRevisionId)) throw new AuthoringError(409, "SYLLABUS_CHANGED");
    if (!progress?.completedBlueprintIds.includes(blueprintId)) throw new AuthoringError(409, "VERSION_LOCKED");
    const completedAt = progress.completedAt[blueprintId] ?? null;
    const base = { courseId, syllabusRevisionId, blueprint, completedAt, legacyAssets: [], learningEvidence: null };
    const adaptive = this.deps.adaptive
      ? await this.deps.adaptive.getCompletedContent({ courseId, syllabusRevisionId, blueprintId, learnerId: "default" }, completedAt)
      : null;
    if (adaptive) return { ...base, source: "adaptive-activity", ...adaptive };
    const learned = [];
    for (const session of await this.deps.learning.listEndedSessionsForVersion(courseId, syllabusRevisionId, blueprintId, LEARNER_ID)) {
      const snapshotId = session.snapshotId;
      if (session.courseId !== courseId || session.syllabusRevisionId !== syllabusRevisionId || session.blueprintId !== blueprintId
        || session.snapshotId !== snapshotId || session.learnerId !== LEARNER_ID || !session.endedAt
        || (completedAt !== null && session.endedAt !== completedAt)) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      const snapshot = await this.deps.versions.readSnapshot(courseId, syllabusRevisionId, blueprintId, snapshotId);
      const meta = snapshot?.manifest.metadata;
      if (!snapshot || !meta || meta.courseId !== courseId || meta.syllabusRevisionId !== syllabusRevisionId
        || meta.versionBlueprintId !== blueprintId || meta.snapshotId !== snapshotId
        || await this.deps.versions.fileSha256(courseId, syllabusRevisionId, blueprintId, snapshotId, "content") !== snapshot.manifest.contentSha256
        || await this.deps.versions.fileSha256(courseId, syllabusRevisionId, blueprintId, snapshotId, "questions") !== snapshot.manifest.questionsSha256
        || snapshot.content.activities.some(activity => !session.activityProgress?.some(entry => entry.activityId === activity.id && entry.state === "completed"))) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      learned.push({ snapshot, session });
    }
    if (learned.length > 1) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    const learnedSource = learned[0];
    if (learnedSource) {
      const { snapshot, session } = learnedSource;
      if (session.attempts !== undefined && !Array.isArray(session.attempts)) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      return { ...base, source: "version-snapshot",
        activities: snapshot.content.activities.map(({ id, title, purpose, contentBlocks }) => ({ id, title, purpose, contentBlocks })),
        summary: snapshot.manifest.metadata.summaryForNextVersion,
        learningEvidence: Array.isArray(session.attempts) ? buildLearningEvidence(
          snapshot.content.activities.map(activity => ({ sourceId: session.snapshotId, activity, questions: snapshot.questions.questions })),
          session.attempts.map(attempt => ({ ...attempt, sourceId: session.snapshotId }))
        ) : null
      };
    }
    const legacyCourse = catalog ? await catalog.getCourse(courseId) : null;
    const legacyAssets = (legacyCourse?.versions.find(version => version.id === blueprintId)?.legacyAssets ?? [])
      .filter(asset => asset.versionId === blueprintId && (asset.kind === "lesson" || asset.kind === "summary"));
    return { ...base, source: legacyAssets.length ? "legacy-html" : "metadata-only", activities: [], summary: null, legacyAssets };
  }
  /** Safe discriminated API result; the legacy direct-caller signature remains unchanged. */
  async startOrResumeForApi(courseId: string, blueprintId: string, key: string): Promise<LearningStartResult> {
    if (this.deps.adaptive && await this.deps.adaptive.isAdaptiveCourse(courseId)) return this.deps.adaptive.startOrResume(courseId, blueprintId, key);
    return { runtimeMode: "version-snapshot", ...await this.startOrResumeSession(courseId, blueprintId, key) };
  }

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

  /**
   * 提交答案（design 2026-09-22 §6.2 锁外判定、锁内落盘）：
   * - 锁外：读快照定位 binding → rule 判定；主线 short-answer + aiEnhanceFeedback + rule 判错
   *   且非空字符串答案时，外呼 AI 语义判定（秒级延迟不进课程锁；AI 只能把 incorrect 升级为
   *   correct，rule 正确永不外呼）。AI 任何失败降级为 rule 结果（design §6.4），提交不报错。
   * - 锁内（§6.2 硬要求）：重新加载会话（锁外副本在 AI 延迟期间可能过期）→ requireOpen →
   *   重新 locateBinding（快照不可变，结果稳定）→ append attempt（含 judgedBy）→ 推进进度 → 落盘。
   */
  async submitAttempt(sessionId: string, bindingId: string, answer: unknown): Promise<AttemptOutcome> {
    const courseId = await this.courseIdOfSession(sessionId);

    // ---- 锁外判定段 ----
    const pre = await this.loadSessionWithSnapshot(sessionId);
    this.requireOpen(pre.session);
    const preLocated = this.locateBinding(pre.snapshot.content.activities, pre.snapshot.questions.questions, bindingId);
    let result = judgeAnswer(preLocated.question, answer);
    let judgedBy: "rule" | "ai" = "rule";
    let aiFeedback: string | null = null;

    const question = preLocated.question;
    const eligible =
      question.type === "short-answer" &&
      (question as { aiEnhanceFeedback?: boolean }).aiEnhanceFeedback === true &&
      typeof answer === "string" &&
      answer.trim() !== "" &&
      result === "incorrect" &&
      this.deps.answerJudge != null;
    if (eligible) {
      try {
        const verdict: AnswerJudgeVerdict = await this.deps.answerJudge!.judge({
          prompt: question.prompt,
          acceptedValues: (question as { accepted: { values: string[] } }).accepted.values,
          answer,
          languageStyle: pre.snapshot.manifest.metadata.languageStyle
        });
        result = verdict.verdict; // 仅在本路径（rule 判错）上，AI 可把 incorrect 升级为 correct
        judgedBy = "ai";
        aiFeedback = verdict.feedback;
      } catch (error) {
        // 降级（design §6.4）：verdict 保持 rule 结果；原因只进服务端日志，不进用户文案
        console.warn("[learning] ai judge degraded:", error instanceof Error ? error.message : String(error));
      }
    }

    // ---- 锁内落盘段（重读重验，不沿用锁外副本）----
    return this.deps.lock.withLock(courseId, async () => {
      const { session, snapshot } = await this.loadSessionWithSnapshot(sessionId);
      this.requireOpen(session);
      const located = this.locateBinding(snapshot.content.activities, snapshot.questions.questions, bindingId);

      const record: LearningAttemptRecord = {
        attemptId: newAttemptId(),
        bindingId,
        questionId: located.question.id,
        activityId: located.activity.id,
        result,
        submittedAt: new Date().toISOString(),
        ...(judgedBy === "ai" ? { judgedBy } : {})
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
            ? judgedBy === "ai"
              ? aiFeedback ?? located.question.feedback.correct
              : located.question.feedback.correct
            : judgedBy === "ai"
              ? aiFeedback ?? located.question.feedback.incorrect
              : located.question.feedback.incorrect;
      // 响应始终标注判定来源（design 验收 3：降级也标 judgedBy:"rule"）；attempt 记录仅在 ai 时落字段
      return { result, feedback, activityCompleted, judgedBy };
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
    const result = await this.withinCompleteVersion(sessionId, async (session, next, endedAt) => {
      if (this.deps.afterVersionCompleted === undefined || next === null) return;
      // 锁已释放（design §4）：调度紧邻下一版；失败不回滚（progress/session 已落盘）
      try {
        await this.deps.afterVersionCompleted({
          courseId: session.courseId,
          syllabusRevisionId: session.syllabusRevisionId,
          completedBlueprintId: session.blueprintId,
          nextBlueprintId: next.id,
          endedAt
        });
      } catch (error) {
        console.warn("[learning] next version prefetch failed:", error instanceof Error ? error.message : String(error));
      }
    });
    return result;
  }

  private async withinCompleteVersion(
    sessionId: string,
    afterLock: (session: LearningSessionRecord, next: { id: string } | null, endedAt: string) => Promise<void>
  ): Promise<CompleteVersionResult> {
    const outcome = await this.deps.lock.withLock(await this.courseIdOfSession(sessionId), async () => {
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

      // 复习分轨钩子（spec §4）：锁内、进度与会话落盘后；失败不回滚主线完成。
      if (this.deps.onVersionCompleted !== undefined) {
        try {
          await this.deps.onVersionCompleted(session.courseId, session);
        } catch (error) {
          console.warn("[review] complete-version hook failed (marker retained for startup recovery)", error);
        }
      }

      const { blueprints } = await this.requireCurrentRevision(session.courseId);
      const index = blueprints.findIndex((entry) => entry.id === session.blueprintId);
      const next = index >= 0 && index + 1 < blueprints.length ? blueprints[index + 1] : null;
      return {
        result: { completed: true as const, endedAt: now, nextBlueprintId: next?.id ?? null } as CompleteVersionResult,
        sessionSnapshot: { ...session, endedAt: now },
        next,
        endedAt: now
      };
    });

    // 课程锁已释放：预生成调度在锁外执行（CourseLock 非重入；design §4）
    await afterLock(outcome.sessionSnapshot, outcome.next, outcome.endedAt);
    return outcome.result;
  }

  /** 当前大纲逐版本状态（大纲页「开始/继续/已完成」解锁数据源；S-B 设计包 C.1/裁定 3）。 */
  async versionStatuses(courseId: string): Promise<{
    courseId: string;
    syllabusRevisionId: string;
    versions: Array<{
      blueprintId: string;
      title: string;
      hasSnapshot: boolean;
      completed: boolean;
      /** 生成状态（design 2026-09-24 §5）：hasSnapshot=true 时恒为 succeeded；无 Job 且无快照 = not-started。 */
      generationStatus: "not-started" | "queued" | "running" | "succeeded" | "failed" | "recovery-required";
      generationJobId?: string;
      generationErrorCode?: string;
      runtimeMode?: "adaptive-activity";
      sessionId?: string;
      runId?: string;
      ready?: boolean;
      plannedCount?: number;
      readyCount?: number;
      completedCount?: number;
      jobId?: string;
      errorCode?: string;
    }>;
  }> {
    if (this.deps.adaptive && await this.deps.adaptive.isAdaptiveCourse(courseId)) return this.deps.adaptive.versionStatuses(courseId);
    const { pointer, blueprints } = await this.requireCurrentRevision(courseId);
    const syllabusRevisionId = pointer.syllabusRevisionId!;
    const progress = (await this.deps.learning.readProgress(courseId)) ?? emptyProgress(courseId, syllabusRevisionId);
    const versions = await Promise.all(
      blueprints.map(async (blueprint) => {
        const hasSnapshot = await this.deps.versions.hasSnapshotAt(courseId, syllabusRevisionId, blueprint.id);
        let generationStatus: "not-started" | "queued" | "running" | "succeeded" | "failed" | "recovery-required" = "not-started";
        let generationJobId: string | undefined;
        let generationErrorCode: string | undefined;
        if (hasSnapshot) {
          generationStatus = "succeeded";
        } else if (this.deps.generationStatusFor !== undefined) {
          const status = await this.deps.generationStatusFor(courseId, syllabusRevisionId, blueprint.id);
          generationStatus = status.status as typeof generationStatus;
          generationJobId = status.jobId;
          generationErrorCode = status.errorCode;
        }
        return {
          blueprintId: blueprint.id,
          title: blueprint.title,
          hasSnapshot,
          completed: progress.completedBlueprintIds.includes(blueprint.id),
          generationStatus,
          ...(generationJobId === undefined ? {} : { generationJobId }),
          ...(generationErrorCode === undefined ? {} : { generationErrorCode })
        };
      })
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
    snapshot: { manifest: VersionSnapshotManifest; content: VersionSnapshotContent; questions: QuestionSet };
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
