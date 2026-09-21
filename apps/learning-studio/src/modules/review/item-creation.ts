import type { LearningAttemptRecord, LearningSessionRecord } from "../../shared/learning-contracts.js";
import type { VersionStore } from "../generation/version-store.js";
import { newReviewItemId, rebuildMarkerSchema, reviewItemSchema } from "./review-schema.js";
import type { ReviewStore } from "./review-store.js";

/**
 * 复习项创建（spec §4/§4.1）：completeVersion 锁内钩子与启动恢复补齐**共用同一核心**
 * （deriveAndPersistReviewItems：推导期望集合 + 自然键去重 + 逐项落盘）。
 *
 * 锁纪律（硬约束）：本模块禁止任何锁调用——CourseLock 非重入，而钩子只能被已持锁的
 * completeVersion 调用（spec §4）；恢复侧的逐课程串行化由外层装配注入（rebuild.ts 同禁）。
 */

export interface ReviewItemCreationDeps {
  review: ReviewStore;
  versions: VersionStore;
  now: () => Date;
}

/** 快照身份四元组（标记与推导共用）。 */
export interface SnapshotIdentity {
  courseId: string;
  syllabusRevisionId: string;
  blueprintId: string;
  snapshotId: string;
}

/** 主线 attempt → 期望复习项（spec §4.0 创建期映射表）。 */
interface ExpectedEntry {
  origin: "wrong-answer" | "reviewable";
  lastResult: "pass" | "gap-found" | null;
  originBindingId: string | null;
  sourceActivityId: string | null;
}

function deriveExpectedItems(
  snapshot: {
    content: { activities: Array<{ id: string; questionBindings: Array<{ bindingId: string; questionId: string }> }> };
    questions: { questions: Array<{ id: string; reviewable: boolean; knowledgePointIds: string[] }> };
  },
  attempts: LearningAttemptRecord[]
): Map<string, ExpectedEntry> {
  const expected = new Map<string, ExpectedEntry>();
  // incorrect → wrong-answer（唯一进入错题本的来源；多次判错只建一项）
  for (const attempt of attempts) {
    if (attempt.result !== "incorrect") continue;
    if (expected.has(attempt.questionId)) continue;
    expected.set(attempt.questionId, {
      origin: "wrong-answer",
      lastResult: "gap-found",
      originBindingId: attempt.bindingId,
      sourceActivityId: attempt.activityId
    });
  }
  // 题目在快照内的首个绑定（reviewable 项溯源；无绑定 → null）
  const bindingByQuestion = new Map<string, { bindingId: string; activityId: string }>();
  for (const activity of snapshot.content.activities) {
    for (const binding of activity.questionBindings) {
      if (!bindingByQuestion.has(binding.questionId)) {
        bindingByQuestion.set(binding.questionId, { bindingId: binding.bindingId, activityId: activity.id });
      }
    }
  }
  // 其余 reviewable === true 且尚无期望项的题目 → reviewable（correct/self-checked/recalled 不预支通过）
  for (const question of snapshot.questions.questions) {
    if (!question.reviewable || expected.has(question.id)) continue;
    const binding = bindingByQuestion.get(question.id);
    expected.set(question.id, {
      origin: "reviewable",
      lastResult: null,
      originBindingId: binding?.bindingId ?? null,
      sourceActivityId: binding?.activityId ?? null
    });
  }
  return expected;
}

/**
 * 共用核心：读快照 → 推导期望项 → 自然键 (courseId, snapshotId, questionId) 去重 → 逐项落盘。
 * 幂等：已存在的题跳过（实时创建重放与恢复补齐均零新增）。快照不可读 → 抛错（fail-closed，
 * 由调用方决定标记去留）。返回创建/跳过计数。
 */
export async function deriveAndPersistReviewItems(
  deps: ReviewItemCreationDeps,
  identity: SnapshotIdentity,
  attempts: LearningAttemptRecord[]
): Promise<{ created: number; skipped: number }> {
  const snapshot = await deps.versions.readSnapshot(identity.courseId, identity.syllabusRevisionId, identity.blueprintId, identity.snapshotId);
  if (snapshot === null) {
    throw new Error(`snapshot unreadable for review items: ${identity.courseId}/${identity.syllabusRevisionId}/${identity.blueprintId}/${identity.snapshotId}`);
  }
  const expected = deriveExpectedItems(snapshot, attempts);
  const existingQuestionIds = new Set(
    (await deps.review.listItems(identity.courseId))
      .filter((item) => item.sourceSnapshotId === identity.snapshotId)
      .map((item) => item.questionId)
  );

  const nowIso = deps.now().toISOString();
  let created = 0;
  let skipped = 0;
  for (const [questionId, entry] of [...expected.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (existingQuestionIds.has(questionId)) {
      skipped += 1;
      continue;
    }
    const question = snapshot.questions.questions.find((item) => item.id === questionId);
    if (question === undefined) continue; // attempt 指向的题目不在快照（异常输入）→ 跳过
    const item = reviewItemSchema.parse({
      itemId: newReviewItemId(),
      courseId: identity.courseId,
      questionId,
      sourceSnapshotId: identity.snapshotId,
      sourceBlueprintId: identity.blueprintId,
      sourceActivityId: entry.sourceActivityId,
      originBindingId: entry.originBindingId,
      knowledgePointIds: question.knowledgePointIds,
      origin: entry.origin,
      status: "pending",
      passStreak: 0,
      lastResult: entry.lastResult,
      nextReviewAt: nowIso, // 新建项初始 = 创建时刻（spec §4 步骤 4）
      createdAt: nowIso,
      updatedAt: nowIso
    });
    await deps.review.saveItem(item);
    created += 1;
  }
  return { created, skipped };
}

/**
 * completeVersion 锁内钩子（标记先行，spec §4 执行顺序）：
 * 1. 先落盘 rebuild 标记——从这一刻起「该快照复习项可能不完整」成为持久事实；
 * 2. 推导 + 幂等写入；
 * 3. 全部项持久化成功才删除标记（任一步失败 → 抛错给调用方，标记留存交启动恢复）。
 * 只能被已持课程锁的 completeVersion 调用；内部不得再进入任何锁。
 */
export async function createReviewItemsFromSession(
  deps: ReviewItemCreationDeps,
  courseId: string,
  session: LearningSessionRecord
): Promise<void> {
  await deps.review.writeMarker(
    rebuildMarkerSchema.parse({
      courseId,
      snapshotId: session.snapshotId,
      syllabusRevisionId: session.syllabusRevisionId,
      blueprintId: session.blueprintId,
      requestedAt: deps.now().toISOString()
    })
  );
  await deriveAndPersistReviewItems(
    deps,
    {
      courseId,
      syllabusRevisionId: session.syllabusRevisionId,
      blueprintId: session.blueprintId,
      snapshotId: session.snapshotId
    },
    session.attempts
  );
  await deps.review.deleteMarker(courseId, session.snapshotId);
}
