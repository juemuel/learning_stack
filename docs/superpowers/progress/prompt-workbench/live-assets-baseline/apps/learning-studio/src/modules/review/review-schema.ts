import { randomUUID } from "node:crypto";
import { z } from "zod";
import { contentSourceSchema, archiveIdSchema, runIdSchema, type ContentSource } from "../../shared/adaptive-contracts.js";
import { COURSE_ID_RE, SNAPSHOT_ID_RE, SYLLABUS_REVISION_ID_RE } from "../../shared/version-contracts.js";

/**
 * 复习轨数据契约（S-D，spec 2026-09-15 §3）。zod schema 为单一事实源，TS 类型由其推导。
 * 刻意不感知快照的 contractRevisionId（计划校对 2026-09-21 #2）——复习锚定自然键
 * (courseId, sourceSnapshotId, questionId)，契约溯源留在快照 manifest 一侧。
 */

export const REVIEW_ITEM_ID_RE = /^review-itm-[0-9a-f]{16}$/;
export const REVIEW_SESSION_ID_RE = /^review-ses-[0-9a-f]{16}$/;

const courseIdSchema = z.string().min(1).max(64).regex(COURSE_ID_RE);
const syllabusRevisionIdSchema = z.string().regex(SYLLABUS_REVISION_ID_RE);
const snapshotIdSchema = z.string().regex(SNAPSHOT_ID_RE);
const blueprintIdSchema = z.string().min(1).max(64).regex(COURSE_ID_RE);
/** 与快照内稳定 id 同字符集（version-contracts stableIdSchema，shared 不导出故本地复制）。 */
const stableIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

// ---- ReviewItem（spec §3.1：题目的复习生命周期）----

export const reviewItemSchema = z.object({
  itemId: z.string().regex(REVIEW_ITEM_ID_RE),
  courseId: courseIdSchema,
  /** 复习主对象 = 题目（规范 §8.4）。 */
  questionId: stableIdSchema,
  /** 题目所在快照（复习题唯一来源，不生成新题）。 */
  sourceSnapshotId: snapshotIdSchema.optional(),
  source: contentSourceSchema.optional(),
  syllabusRevisionId: syllabusRevisionIdSchema.optional(),
  /** Version 聚合展示用。 */
  sourceBlueprintId: blueprintIdSchema,
  sourceActivityId: stableIdSchema.nullable(),
  /** 生成该复习项的原始绑定。 */
  originBindingId: stableIdSchema.nullable(),
  /** 仅作标签，不驱动调度。 */
  knowledgePointIds: z.array(stableIdSchema).max(100),
  origin: z.enum(["wrong-answer", "reviewable"]),
  status: z.enum(["pending", "mastered", "needs-review"]),
  /** 连续判对次数（间隔阶梯输入）。 */
  passStreak: z.number().int().min(0),
  lastResult: z.enum(["pass", "gap-found"]).nullable(),
  /** 下次可复习时间（ISO；初始 = 创建时刻）。 */
  nextReviewAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
}).superRefine(validateReviewSource);

export type ReviewItem = z.infer<typeof reviewItemSchema>;

// ---- ReviewSession（spec §3.2：复习行为记录）----

export const reviewSessionSchema = z.object({
  reviewSessionId: z.string().regex(REVIEW_SESSION_ID_RE),
  courseId: courseIdSchema,
  /** 本次会话复习的快照（创建时固定）。 */
  items: z
    .array(
      z.object({
        itemId: z.string().regex(REVIEW_ITEM_ID_RE),
        questionId: stableIdSchema,
        sourceSnapshotId: snapshotIdSchema.optional(),
        source: contentSourceSchema.optional(),
        syllabusRevisionId: syllabusRevisionIdSchema.optional(),
        sourceBlueprintId: blueprintIdSchema.optional(),
        sourceActivityId: stableIdSchema.nullable().optional(),
        answered: z.boolean(),
        result: z.enum(["pass", "gap-found"]).nullable()
      }).superRefine(validateReviewSource)
    )
    .max(20),
  /** 队列来源：到期复习 / 错题本重练。 */
  mode: z.enum(["review", "wrong-answer"]),
  /** 创建幂等键（同键重放返回原会话）。 */
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128),
  startedAt: z.string().datetime(),
  /** 全部 items answered 时服务端闭合。 */
  endedAt: z.string().datetime().nullable()
});

export type ReviewSessionRecord = z.infer<typeof reviewSessionSchema>;

// ---- rebuild 标记（spec §3.3/§4.1：意图先行，恢复成功后删除）----

const legacyRebuildMarkerSchema = z.object({
  kind: z.literal("version-snapshot").optional(),
  courseId: courseIdSchema,
  snapshotId: snapshotIdSchema,
  syllabusRevisionId: syllabusRevisionIdSchema,
  blueprintId: blueprintIdSchema,
  requestedAt: z.string().datetime()
});

export const rebuildMarkerSchema = z.union([
  legacyRebuildMarkerSchema,
  z.object({
    kind: z.literal("activity-run"), courseId: courseIdSchema,
    syllabusRevisionId: syllabusRevisionIdSchema, blueprintId: blueprintIdSchema,
    runId: runIdSchema, archiveId: archiveIdSchema,
    requestedAt: z.string().datetime(), snapshotId: z.undefined().optional()
  }).strict()
]);

export type RebuildMarker = z.infer<typeof rebuildMarkerSchema>;

// ---- id 工厂（与 S-A/S-B id 属性同款：不透明/不可变/路径安全）----

/** 不透明 itemId：`review-itm-` + 16 位 hex。 */
export function newReviewItemId(): string {
  return `review-itm-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

/** 不透明 reviewSessionId：`review-ses-` + 16 位 hex。 */
export function newReviewSessionId(): string {
  return `review-ses-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function normalizeReviewSource(record: { source?: ContentSource; sourceSnapshotId?: string }): ContentSource {
  if (record.source) return contentSourceSchema.parse(record.source);
  return contentSourceSchema.parse({ kind: "version-snapshot", snapshotId: record.sourceSnapshotId });
}

export function reviewSourceKey(source: ContentSource): string {
  return source.kind === "version-snapshot"
    ? `version-snapshot:${source.snapshotId}`
    : `activity-snapshot:${source.runId}:${source.activitySnapshotId}`;
}

function validateReviewSource(record: { source?: ContentSource; sourceSnapshotId?: string; syllabusRevisionId?: string }, context: z.RefinementCtx): void {
  if (!record.source && !record.sourceSnapshotId) context.addIssue({ code: "custom", message: "review source is required" });
  if (record.source?.kind === "activity-snapshot" && (record.sourceSnapshotId || !record.syllabusRevisionId)) {
    context.addIssue({ code: "custom", message: "adaptive source requires historical revision and cannot use sourceSnapshotId" });
  }
  if (record.source?.kind === "version-snapshot" && record.sourceSnapshotId && record.source.snapshotId !== record.sourceSnapshotId) {
    context.addIssue({ code: "custom", message: "legacy source mismatch" });
  }
}
