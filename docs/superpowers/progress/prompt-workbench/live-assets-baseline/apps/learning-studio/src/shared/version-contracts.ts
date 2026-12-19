import { z } from "zod";

/**
 * Version 内容契约（S-B，spec §7/§8 逐字段）。zod schema 为单一事实源，TS 类型由其推导；
 * 语义独立（questionId 可跨快照复用寻址）、物理上随快照留存（manifest/content/questions 三文件，§14.2）。
 */

// ---- id 字符集（与 modules/syllabus/syllabus-schema.ts 同构；shared 不反向依赖 modules）----

export const COURSE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
export const SYLLABUS_REVISION_ID_RE = /^syl-[a-z0-9]{1,40}$/;
/** snapshotId：`snap-` + 16 hex（不透明/不可变/路径安全，沿用 S-A id 属性）。 */
export const SNAPSHOT_ID_RE = /^snap-[0-9a-f]{16}$/;

const courseIdSchema = z.string().min(1).max(64).regex(COURSE_ID_RE);
const syllabusRevisionIdSchema = z.string().regex(SYLLABUS_REVISION_ID_RE);
const blueprintIdSchema = z.string().min(1).max(64).regex(COURSE_ID_RE);
const snapshotIdSchema = z.string().regex(SNAPSHOT_ID_RE);
/** 快照内稳定 id（activity/block/binding/question），路径与 DOM 安全。 */
const stableIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/);

// ---- Activity / completionRule（spec §7.2）----

export const completionRuleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("required-questions-correct") }),
  z.object({ type: z.literal("content-read") }),
  z.object({ type: z.literal("review-checkpoint") })
]);

// ---- ContentBlock（spec §7.3：公共 11 类封闭判别联合；每块稳定 blockId、封闭载荷、不携带布局）----

const blockIdShape = { blockId: stableIdSchema };

const contentBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("heading"), ...blockIdShape, level: z.number().int().min(1).max(3), text: z.string().min(1).max(500) }),
  z.object({ type: z.literal("prose"), ...blockIdShape, paragraphs: z.array(z.string().min(1).max(5000)).min(1).max(50) }),
  z.object({ type: z.literal("list"), ...blockIdShape, ordered: z.boolean(), items: z.array(z.string().min(1).max(2000)).min(1).max(100) }),
  z.object({
    type: z.literal("table"),
    ...blockIdShape,
    headers: z.array(z.string().min(1).max(200)).min(1).max(20),
    rows: z.array(z.array(z.string().max(2000)).min(1).max(20)).min(1).max(200)
  }),
  z.object({ type: z.literal("callout"), ...blockIdShape, tone: z.enum(["info", "warning", "tip"]), text: z.string().min(1).max(5000) }),
  z.object({ type: z.literal("quote"), ...blockIdShape, text: z.string().min(1).max(5000), source: z.string().max(200).optional() }),
  z.object({ type: z.literal("code"), ...blockIdShape, language: z.string().min(1).max(40), code: z.string().min(1).max(20000) }),
  z.object({ type: z.literal("formula"), ...blockIdShape, latex: z.string().min(1).max(2000) }),
  // image 引用媒体资产，不内嵌 HTML（spec §7.3）
  z.object({ type: z.literal("image"), ...blockIdShape, assetRef: z.string().min(1).max(500), alt: z.string().min(1).max(500) }),
  z.object({ type: z.literal("summary"), ...blockIdShape, points: z.array(z.string().min(1).max(2000)).min(1).max(50) }),
  z.object({ type: z.literal("divider"), ...blockIdShape }),
  // ---- 领域类型（MVP 注册表启用五个；注册表可扩展，spec §7.3/§10）----
  z.object({
    type: z.literal("vocabulary-grid"),
    ...blockIdShape,
    entries: z
      .array(z.object({ term: z.string().min(1).max(200), reading: z.string().max(200).optional(), meaning: z.string().min(1).max(1000) }))
      .min(1)
      .max(100)
  }),
  z.object({
    type: z.literal("kana-grid"),
    ...blockIdShape,
    cells: z.array(z.object({ kana: z.string().min(1).max(10), romaji: z.string().min(1).max(50) })).min(1).max(200)
  }),
  z.object({
    type: z.literal("grammar-pattern"),
    ...blockIdShape,
    pattern: z.string().min(1).max(500),
    explanation: z.string().min(1).max(5000),
    examples: z.array(z.string().min(1).max(2000)).min(1).max(20)
  }),
  z.object({
    type: z.literal("dialogue-table"),
    ...blockIdShape,
    lines: z.array(z.object({ speaker: z.string().min(1).max(100), text: z.string().min(1).max(2000) })).min(1).max(100)
  }),
  z.object({
    type: z.literal("reading-passage"),
    ...blockIdShape,
    title: z.string().min(1).max(200).optional(),
    paragraphs: z.array(z.string().min(1).max(5000)).min(1).max(50)
  })
]);

export type ContentBlock = z.infer<typeof contentBlockSchema>;

// ---- Question（spec §7.4：QuestionCommon & QuestionVariant 封闭判别联合；无自由 answer 字段）----

const choiceSchema = z.object({ id: stableIdSchema, text: z.string().min(1).max(2000) });
const choicesSchema = z.array(choiceSchema).min(2).max(10);

const questionCommonShape = {
  id: stableIdSchema,
  prompt: z.string().min(1).max(4000),
  feedback: z.object({ correct: z.string().max(4000), incorrect: z.string().max(4000) }),
  knowledgePointIds: z.array(stableIdSchema).max(100),
  reviewable: z.boolean()
};

const questionVariantSchemas = [
  z.object({ type: z.literal("single-choice"), ...questionCommonShape, choices: choicesSchema, correctChoiceId: stableIdSchema }),
  z.object({ type: z.literal("multiple-choice"), ...questionCommonShape, choices: choicesSchema, correctChoiceIds: z.array(stableIdSchema).min(1).max(10) }),
  z.object({
    type: z.literal("short-answer"),
    ...questionCommonShape,
    accepted: z.object({
      normalize: z.enum(["trim", "trim-lower", "none"]),
      values: z.array(z.string().min(1).max(500)).min(1).max(50)
    }),
    aiEnhanceFeedback: z.boolean()
  }),
  z.object({ type: z.literal("self-check"), ...questionCommonShape, rubric: z.array(z.string().min(1).max(2000)).min(1).max(20) }),
  z.object({ type: z.literal("recall-prompt"), ...questionCommonShape, hints: z.array(z.string().min(1).max(1000)).min(1).max(10) })
] as const;

export const questionSchema = z
  .discriminatedUnion("type", questionVariantSchemas)
  .superRefine((question, ctx) => {
    // 判定载荷闭合：正确答案必须落在 choices 集合内且 choices id 不重复（spec §7.4）
    if (question.type !== "single-choice" && question.type !== "multiple-choice") return;
    const choiceIds = question.choices.map((choice) => choice.id);
    if (new Set(choiceIds).size !== choiceIds.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["choices"], message: "duplicate choice id" });
    }
    const correctIds = question.type === "single-choice" ? [question.correctChoiceId] : question.correctChoiceIds;
    if (new Set(correctIds).size !== correctIds.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["correctChoiceIds" in question ? "correctChoiceIds" : "correctChoiceId"], message: "duplicate correct choice id" });
    }
    for (const correctId of correctIds) {
      if (!choiceIds.includes(correctId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["correctChoiceIds" in question ? "correctChoiceIds" : "correctChoiceId"], message: `correct choice id not in choices: ${correctId}` });
      }
    }
  });

export type Question = z.infer<typeof questionSchema>;

/** rule 判定题（必做 binding 只能引用这些；spec §7.4）。 */
const RULE_JUDGED_QUESTION_TYPES = new Set(["single-choice", "multiple-choice", "short-answer"]);

// ---- QuestionBinding（spec §7.5）----

export const questionBindingSchema = z.object({
  bindingId: stableIdSchema,
  questionId: stableIdSchema,
  placement: z.union([z.literal("activity-end"), z.object({ anchorBlockId: stableIdSchema })]),
  required: z.boolean(),
  order: z.number().int().min(0).max(1000)
});

export type QuestionBinding = z.infer<typeof questionBindingSchema>;

// ---- Activity（spec §7.2；MVP 所有 Activity 都参与完成，无 required/optional 字段）----

export const activitySchema = z.object({
  id: stableIdSchema,
  title: z.string().min(1).max(200),
  kind: z.string().min(1).max(64),
  purpose: z.string().min(1).max(1000),
  contentBlocks: z.array(contentBlockSchema).max(200),
  questionBindings: z.array(questionBindingSchema).max(100),
  completionRule: completionRuleSchema
});

export type Activity = z.infer<typeof activitySchema>;

// ---- 三文件布局（spec §14.2；manifest 绑定成功 attempt，spec §9.2）----

export const generationAttemptIdentitySchema = z.object({
  attemptNo: z.number().int().min(1),
  eventId: z.string().min(1).max(64),
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128)
});

export type GenerationAttemptIdentity = z.infer<typeof generationAttemptIdentitySchema>;

export const versionSnapshotValidationSchema = z.object({
  status: z.literal("valid"),
  gateVersion: z.string().min(1).max(64),
  checkedAt: z.string().datetime()
});

export type VersionSnapshotValidation = z.infer<typeof versionSnapshotValidationSchema>;

/**
 * spec §7.1 metadata 字段 1:1（schemaVersion 提升到 manifest 顶层，与 syllabus manifest 同构）。
 * contractRevisionId（Task 5 / spec 2026-09-21 §13.3）：生成该快照的已批准 Contract 溯源；
 * 读取兼容旧快照（无字段 = 历史数据），新写入必填（WriteSnapshotInput 层强制）。
 */
export const CONTRACT_REVISION_ID_RE = /^ctr-[a-z0-9]{1,40}$/;

export const versionSnapshotMetadataSchema = z.object({
  snapshotId: snapshotIdSchema,
  courseId: courseIdSchema,
  syllabusRevisionId: syllabusRevisionIdSchema,
  versionBlueprintId: blueprintIdSchema,
  generatorStrategy: z.string().min(1).max(64),
  generatedAt: z.string().datetime(),
  validation: versionSnapshotValidationSchema,
  summaryForNextVersion: z.string().min(1).max(4000),
  contractRevisionId: z.string().regex(CONTRACT_REVISION_ID_RE).optional(),
  /** 快照生成时的课程语言风格（design 2026-09-22 §13.6）：AI 判定反馈的语气来源；
   * 生成时捕获（自包含），存量快照无字段 → 运行时回退「简体中文」。 */
  languageStyle: z.string().min(1).max(200).optional()
});

export type VersionSnapshotMetadata = z.infer<typeof versionSnapshotMetadataSchema>;

/**
 * manifest.json（spec §14.2：metadata + 事件身份 + sha256 完整性）。
 * metadata.snapshotId 是探针（hasAnySnapshot/hasSnapshotAt）认定的「已提交」标志（spec §7.1）；
 * attempt 是最终成功 attempt 的身份（spec §9.2：绑成功 attempt，不是第一次 started）。
 */
export const versionSnapshotManifestSchema = z.object({
  schemaVersion: z.literal(1),
  metadata: versionSnapshotMetadataSchema,
  attempt: generationAttemptIdentitySchema,
  contentSha256: sha256HexSchema,
  questionsSha256: sha256HexSchema
});

export type VersionSnapshotManifest = z.infer<typeof versionSnapshotManifestSchema>;

export const versionSnapshotContentSchema = z.object({
  activities: z.array(activitySchema).min(1).max(100)
});

export type VersionSnapshotContent = z.infer<typeof versionSnapshotContentSchema>;

export const questionSetSchema = z.object({
  questions: z.array(questionSchema).min(1).max(500)
});

export type QuestionSet = z.infer<typeof questionSetSchema>;

// ---- 结构自洽校验器（生成器与质量门检查 1/2 共用；spec §7.2/§7.5/§9.8#2）----

/**
 * 跨实体一致性检查，返回 issue 列表（空 = 通过）。schema 无法表达的引用闭合与
 * completionRule↔binding 自洽都在这里：
 * - activity/block/binding/question id 唯一（bindingId 快照内唯一——学习端点按其寻址）；
 * - binding.questionId ∈ questions.json；anchorBlockId ∈ 本 Activity blocks；
 * - required binding 只能引用 rule 判定题；含 required binding 的 Activity 必须 required-questions-correct。
 */
export function validateSnapshotConsistency(snapshot: {
  content: Pick<VersionSnapshotContent, "activities">;
  questions: Pick<QuestionSet, "questions">;
}): string[] {
  const issues: string[] = [];
  const questionById = new Map(snapshot.questions.questions.map((question) => [question.id, question]));

  const seenQuestionIds = new Set<string>();
  for (const question of snapshot.questions.questions) {
    if (seenQuestionIds.has(question.id)) issues.push(`duplicate questionId: ${question.id}`);
    seenQuestionIds.add(question.id);
  }

  const seenActivityIds = new Set<string>();
  const seenBindingIds = new Set<string>();
  for (const activity of snapshot.content.activities) {
    if (seenActivityIds.has(activity.id)) issues.push(`duplicate activityId: ${activity.id}`);
    seenActivityIds.add(activity.id);

    const blockIds = new Set(activity.contentBlocks.map((block) => block.blockId));
    if (blockIds.size !== activity.contentBlocks.length) issues.push(`duplicate blockId in activity: ${activity.id}`);

    const hasRequiredBinding = activity.questionBindings.some((binding) => binding.required);
    if (hasRequiredBinding && activity.completionRule.type !== "required-questions-correct") {
      issues.push(`activity ${activity.id}: required binding requires completionRule required-questions-correct`);
    }
    for (const binding of activity.questionBindings) {
      if (seenBindingIds.has(binding.bindingId)) issues.push(`duplicate bindingId: ${binding.bindingId}`);
      seenBindingIds.add(binding.bindingId);

      const question = questionById.get(binding.questionId);
      if (!question) {
        issues.push(`binding ${binding.bindingId}: questionId not in questions.json: ${binding.questionId}`);
      } else if (binding.required && !RULE_JUDGED_QUESTION_TYPES.has(question.type)) {
        issues.push(`binding ${binding.bindingId}: required binding must reference a rule-judged question (${binding.questionId}: ${question.type})`);
      }
      if (typeof binding.placement !== "string" && !blockIds.has(binding.placement.anchorBlockId)) {
        issues.push(`binding ${binding.bindingId}: anchorBlockId not in activity ${activity.id}: ${binding.placement.anchorBlockId}`);
      }
    }
  }
  return issues;
}

// ---- LearningSession / Attempt / 主线进度（spec §8.2/§8.3/§8.5；复习轨字段 MVP 预留）----

export const attemptResultSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rule"), correct: z.boolean() }),
  z.object({ type: z.literal("self-check"), selfAssessment: z.enum(["pass", "gap-found"]) })
]);

export type AttemptResult = z.infer<typeof attemptResultSchema>;

export const attemptSchema = z.object({
  questionId: stableIdSchema,
  bindingId: stableIdSchema,
  activityId: stableIdSchema,
  generatedVersionSnapshotId: snapshotIdSchema,
  mode: z.enum(["mainline", "review", "wrong-answer", "mock"]),
  submittedAt: z.string().datetime(),
  result: attemptResultSchema,
  /** 复习轨专用（spec §8.5）：主线 attempt 不带。 */
  reviewSessionId: z.string().min(1).max(128).optional(),
  reviewItemId: z.string().min(1).max(128).optional()
});

export type Attempt = z.infer<typeof attemptSchema>;

export const learningSessionSchema = z.object({
  sessionId: z.string().min(1).max(128),
  generatedVersionSnapshotId: snapshotIdSchema,
  /** 断点恢复目标（spec §8.3：恢复到最后一次 Activity）。 */
  lastActivityId: stableIdSchema.nullable(),
  activityProgress: z.array(
    z.object({
      activityId: stableIdSchema,
      state: z.enum(["not-started", "in-progress", "completed"])
    })
  ),
  attempts: z.array(attemptSchema),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime().nullable()
});

export type LearningSession = z.infer<typeof learningSessionSchema>;

/** 主线进度（learning/progress/<courseId>.json）："最早未完成"由它 + 当前大纲 blueprint 顺序推导。 */
export const courseLearningProgressSchema = z.object({
  courseId: courseIdSchema,
  syllabusRevisionId: syllabusRevisionIdSchema,
  completedVersions: z.array(
    z.object({
      blueprintId: blueprintIdSchema,
      snapshotId: snapshotIdSchema,
      completedAt: z.string().datetime()
    })
  ),
  updatedAt: z.string().datetime()
});

export type CourseLearningProgress = z.infer<typeof courseLearningProgressSchema>;
