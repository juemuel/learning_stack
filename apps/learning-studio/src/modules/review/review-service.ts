import { createHash } from "node:crypto";
import { judgeAnswer, sanitizeQuestion, type JudgedResult, type SanitizedQuestion } from "../../shared/question-judging.js";
import type { ContentSource } from "../../shared/adaptive-contracts.js";
import { ReviewSourceResolver } from "./source-resolver.js";
import { normalizeReviewSource, reviewSourceKey } from "./review-schema.js";
import type { Question } from "../../shared/version-contracts.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { VersionStore } from "../generation/version-store.js";
import { newReviewSessionId, reviewSessionSchema, type ReviewItem, type ReviewSessionRecord } from "./review-schema.js";
import type { ReviewStore } from "./review-store.js";
import { applyReviewResult, toReviewResult } from "./scheduler.js";
import type { MistakeArchiveDTO, MistakeArchiveEntry } from "../../shared/learning-home-contracts.js";

/** 单次复习会话上界（spec §3.2：至多 20 个 items）。 */
export const MAX_REVIEW_SESSION_ITEMS = 20;

export interface ReviewServiceDeps {
  review: ReviewStore;
  versions: VersionStore;
  resolver?: ReviewSourceResolver;
  lock: CourseLock;
  now: () => Date;
}

/** 队列条目（脱敏题目视图；不含任何判定载荷，spec §6/§14.4）。 */
export interface ReviewQueueEntry {
  itemId: string;
  questionId: string;
  sourceSnapshotId?: string;
  source: ContentSource;
  origin: ReviewItem["origin"];
  status: ReviewItem["status"];
  passStreak: number;
  nextReviewAt: string;
  question: SanitizedQuestion;
}

export interface ReviewSummary {
  courseId: string;
  pending: number;
  due: number;
  mastered: number;
  needsReview: number;
  wrongAnswerOpen: number;
}

export interface ReviewMasteryVersion {
  blueprintId: string;
  total: number;
  mastered: number;
  pending: number;
  needsReview: number;
}

export interface ReviewSessionView {
  session: {
    reviewSessionId: string;
    courseId: string;
    mode: ReviewSessionRecord["mode"];
    startedAt: string;
    endedAt: string | null;
    items: ReviewSessionRecord["items"];
  };
  questions: SanitizedQuestion[];
  questionItems: Array<{ itemId: string; source: ContentSource; question: SanitizedQuestion }>;
}

export interface ReviewAttemptOutcome {
  result: "pass" | "gap-found";
  judged: JudgedResult;
  feedback: string;
  nextReviewAt: string;
  sessionEnded: boolean;
}

function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/**
 * 复习会话编排（spec §6）：队列查询、开始复习会话、复习作答（服务端判题 + 调度推进）、
 * 掌握聚合。独立于 completeVersion 运行——每个端点方法各自进入课程锁（spec §4 锁纪律：
 * 与钩子的「锁内普通方法」相对，两类入口不得混用同一约束）。
 */
export class ReviewService {
  readonly resolver: ReviewSourceResolver;
  constructor(readonly deps: ReviewServiceDeps) {
    this.resolver = deps.resolver ?? new ReviewSourceResolver({ versions: deps.versions });
  }

  async summary(courseId: string): Promise<ReviewSummary> {
    return this.deps.lock.withLock(courseId, async () => {
      const now = this.deps.now().getTime();
      const items = await this.deps.review.listItems(courseId);
      return {
        courseId,
        pending: items.filter((item) => item.status === "pending").length,
        due: items.filter((item) => item.status !== "mastered" && new Date(item.nextReviewAt).getTime() <= now).length,
        mastered: items.filter((item) => item.status === "mastered").length,
        needsReview: items.filter((item) => item.status === "needs-review").length,
        wrongAnswerOpen: items.filter((item) => item.origin === "wrong-answer" && item.status !== "mastered").length
      };
    });
  }

  async queue(courseId: string): Promise<ReviewQueueEntry[]> {
    return this.deps.lock.withLock(courseId, async () => {
      const now = this.deps.now().getTime();
      const items = (await this.deps.review.listItems(courseId))
        .filter((item) => item.status !== "mastered" && new Date(item.nextReviewAt).getTime() <= now)
        .sort((a, b) => (a.nextReviewAt < b.nextReviewAt ? -1 : a.nextReviewAt > b.nextReviewAt ? 1 : 0));
      return Promise.all(items.map(async (item) => this.queueEntry(item)));
    });
  }

  /** Archived learning mistakes, including mastered entries; no answers or private evidence. */
  async mistakes(courseId: string): Promise<MistakeArchiveDTO> {
    return this.deps.lock.withLock(courseId, async () => {
      const [items, sessions] = await Promise.all([
        this.deps.review.listItems(courseId), this.deps.review.listSessions(courseId)
      ]);
      const histories = new Map<string, MistakeArchiveEntry["history"]>();
      for (const session of sessions) {
        for (const item of session.items) {
          if (!item.answered || item.result === null) continue;
          const history = histories.get(item.itemId) ?? [];
          history.push({ sessionStartedAt: session.startedAt, result: item.result });
          histories.set(item.itemId, history);
        }
      }
      const entries = await Promise.all(items.filter(item => item.origin === "wrong-answer").map(async (item): Promise<MistakeArchiveEntry> => {
        let question: SanitizedQuestion | null = null;
        try {
          const resolved = await this.resolver.resolve(courseId, normalizeReviewSource(item), item.questionId);
          question = sanitizeQuestion(resolved.question);
        } catch {
          // Keep the learning fact even if its historical content cannot be read.
        }
        return {
          itemId: item.itemId, sourceBlueprintId: item.sourceBlueprintId, sourceActivityId: item.sourceActivityId,
          status: item.status, passStreak: item.passStreak, nextReviewAt: item.nextReviewAt,
          createdAt: item.createdAt, updatedAt: item.updatedAt, question,
          history: (histories.get(item.itemId) ?? []).sort((a, b) => a.sessionStartedAt.localeCompare(b.sessionStartedAt))
        };
      }));
      entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.itemId.localeCompare(b.itemId));
      return { courseId, entries };
    });
  }

  async mastery(courseId: string): Promise<{ courseId: string; versions: ReviewMasteryVersion[] }> {
    return this.deps.lock.withLock(courseId, async () => {
      const items = await this.deps.review.listItems(courseId);
      const byBlueprint = new Map<string, ReviewMasteryVersion>();
      for (const item of items) {
        const bucket =
          byBlueprint.get(item.sourceBlueprintId) ??
          { blueprintId: item.sourceBlueprintId, total: 0, mastered: 0, pending: 0, needsReview: 0 };
        bucket.total += 1;
        if (item.status === "mastered") bucket.mastered += 1;
        else if (item.status === "needs-review") bucket.needsReview += 1;
        else bucket.pending += 1;
        byBlueprint.set(item.sourceBlueprintId, bucket);
      }
      const versions = [...byBlueprint.values()].sort((a, b) => (a.blueprintId < b.blueprintId ? -1 : 1));
      return { courseId, versions };
    });
  }

  async startOrResumeSession(
    courseId: string,
    mode: ReviewSessionRecord["mode"],
    idempotencyKey: string
  ): Promise<{ session: ReviewSessionRecord; created: boolean }> {
    return this.deps.lock.withLock(courseId, async () => {
      const requestHash = hashRequest({ courseId, mode });
      const existing = await this.deps.review.findSessionByKey(courseId, idempotencyKey);
      if (existing !== null) {
        if (existing.requestHash !== requestHash) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 Idempotency-Key 已用于其他复习请求");
        }
        return { session: existing, created: false };
      }
      const now = this.deps.now();
      const items = await this.deps.review.listItems(courseId);
      const candidates =
        mode === "review"
          ? items.filter((item) => item.status !== "mastered" && new Date(item.nextReviewAt).getTime() <= now.getTime())
          : items.filter((item) => item.origin === "wrong-answer" && item.status !== "mastered"); // 错题本不受到期约束（spec §5）
      const selected = candidates
        .sort((a, b) => (a.nextReviewAt < b.nextReviewAt ? -1 : a.nextReviewAt > b.nextReviewAt ? 1 : 0))
        .slice(0, MAX_REVIEW_SESSION_ITEMS);
      if (selected.length === 0) {
        throw new AuthoringError(404, "REVIEW_QUEUE_EMPTY", mode === "review" ? "当前没有到期的复习项" : "没有可重练的错题");
      }
      const record = reviewSessionSchema.parse({
        reviewSessionId: newReviewSessionId(),
        courseId,
        items: await Promise.all(selected.map(async item => {
          const source = normalizeReviewSource(item);
          const resolved = await this.resolver.resolve(courseId, source, item.questionId);
          return {
            itemId: item.itemId, questionId: item.questionId,
            ...(item.sourceSnapshotId ? { sourceSnapshotId: item.sourceSnapshotId } : {}),
            source, syllabusRevisionId: resolved.syllabusRevisionId,
            sourceBlueprintId: resolved.blueprintId, sourceActivityId: resolved.activityId,
            answered: false, result: null
          };
        })),
        mode,
        key: idempotencyKey,
        requestHash,
        startedAt: now.toISOString(),
        endedAt: null
      });
      await this.deps.review.saveSession(record);
      return { session: record, created: true };
    });
  }

  async getSessionView(reviewSessionId: string): Promise<ReviewSessionView> {
    const stored = await this.deps.review.findSessionById(reviewSessionId);
    if (stored === null) throw new AuthoringError(404, "REVIEW_SESSION_NOT_FOUND");
    const questions = await Promise.all(
      stored.items.map(async (entry) => sanitizeQuestion(await this.loadQuestion(stored.courseId, normalizeReviewSource(entry), entry.questionId)))
    );
    return {
      session: {
        reviewSessionId: stored.reviewSessionId,
        courseId: stored.courseId,
        mode: stored.mode,
        startedAt: stored.startedAt,
        endedAt: stored.endedAt,
        items: stored.items
      },
      questions,
      questionItems: stored.items.map((entry, index) => ({ itemId: entry.itemId,
        source: normalizeReviewSource(entry), question: questions[index]! }))
    };
  }

  async submitAttempt(
    reviewSessionId: string,
    itemId: string,
    answer: unknown,
    selfAssessment: "pass" | "gap-found" | null
  ): Promise<ReviewAttemptOutcome> {
    const located = await this.deps.review.findSessionById(reviewSessionId);
    if (located === null) throw new AuthoringError(404, "REVIEW_SESSION_NOT_FOUND");
    return this.deps.lock.withLock(located.courseId, async () => {
      const session = (await this.deps.review.readSession(located.courseId, reviewSessionId)) ?? located;
      if (session.endedAt !== null) throw new AuthoringError(409, "SESSION_CONFLICT", "复习会话已结束");

      const entry = session.items.find((item) => item.itemId === itemId);
      if (entry === undefined) throw new AuthoringError(404, "REVIEW_ITEM_NOT_FOUND", "该复习项不属于本会话"); // 归属校验（spec §8）
      if (entry.answered) throw new AuthoringError(409, "SESSION_CONFLICT", "该题已作答");

      const item = await this.deps.review.readItem(session.courseId, itemId);
      if (item === null) throw new AuthoringError(404, "REVIEW_ITEM_NOT_FOUND");
      if (item.questionId !== entry.questionId || reviewSourceKey(normalizeReviewSource(item)) !== reviewSourceKey(normalizeReviewSource(entry))) {
        throw new AuthoringError(404, "REVIEW_ITEM_NOT_FOUND", "复习项与会话记录不一致");
      }
      const question = await this.loadQuestion(session.courseId, normalizeReviewSource(item), item.questionId);

      const judged = judgeAnswer(question, answer);
      const result = toReviewResult(judged, selfAssessment);
      const updated = applyReviewResult(item, result, this.deps.now());
      await this.deps.review.saveItem(updated);

      entry.answered = true;
      entry.result = result;
      const sessionEnded = session.items.every((candidate) => candidate.answered);
      if (sessionEnded) session.endedAt = this.deps.now().toISOString();
      await this.deps.review.saveSession(session);

      const feedback =
        question.type === "self-check" || question.type === "recall-prompt"
          ? ""
          : judged === "correct"
            ? question.feedback.correct
            : question.feedback.incorrect;
      return { result, judged, feedback, nextReviewAt: updated.nextReviewAt, sessionEnded };
    });
  }

  // ---- 私有 helper（锁内调用）----

  private async queueEntry(item: ReviewItem): Promise<ReviewQueueEntry> {
    return {
      itemId: item.itemId,
      questionId: item.questionId,
      ...(item.sourceSnapshotId ? { sourceSnapshotId: item.sourceSnapshotId } : {}),
      source: normalizeReviewSource(item),
      origin: item.origin,
      status: item.status,
      passStreak: item.passStreak,
      nextReviewAt: item.nextReviewAt,
      question: sanitizeQuestion(await this.loadQuestion(item.courseId, normalizeReviewSource(item), item.questionId))
    };
  }

  /** 复习题唯一来源 = 原快照题目（questionId + sourceSnapshotId 定位，不生成新题，spec §2）。 */
  private async loadQuestion(courseId: string, source: ContentSource, questionId: string): Promise<Question> {
    return (await this.resolver.resolve(courseId, source, questionId)).question;
  }
}
