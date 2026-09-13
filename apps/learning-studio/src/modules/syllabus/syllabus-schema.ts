import { z } from "zod";
import { teachingNormsSchema } from "./teaching-norms.js";
import type { SyllabusDraft, SyllabusRevisionContent } from "../../shared/syllabus-contracts.js";

export { teachingNormsSchema };

/** 与 authoring 的 slug 字符集一致（courseId/versionBlueprint id 共用）。 */
export const COURSE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
export const SYLLABUS_REVISION_ID_RE = /^syl-[a-z0-9]{1,40}$/;

export const courseIdSchema = z.string().min(1).max(64).regex(COURSE_ID_RE);
export const syllabusRevisionIdSchema = z.string().regex(SYLLABUS_REVISION_ID_RE);

// ---- 用户参考资料（B-1 第二层 / spec 2026-09-14：只来自请求输入，有界）----

export const userReferenceSchema = z.object({
  label: z.string().trim().min(1).max(120),
  content: z.string().min(1).max(4_000)
});
export const userReferencesSchema = z.array(userReferenceSchema).max(4);

export const boundariesSchema = z.object({
  professional: z.array(z.string().min(1).max(200)),
  safety: z.array(z.string().min(1).max(200)),
  copyright: z.array(z.string().min(1).max(200))
});

export const versionBlueprintSchema = z.object({
  id: courseIdSchema,
  title: z.string().min(1).max(200),
  introduction: z.string().min(1).max(1000),
  learningGoal: z.string().min(1).max(1000),
  scope: z.string().min(1).max(1000),
  estimatedStudyTime: z.string().min(1).max(100),
  boundaries: boundariesSchema
});

export const versionBlueprintListSchema = z
  .array(versionBlueprintSchema)
  .min(1)
  .superRefine((blueprints, ctx) => {
    const seen = new Set<string>();
    blueprints.forEach((blueprint, index) => {
      if (seen.has(blueprint.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "id"], message: `duplicate blueprint id: ${blueprint.id}` });
      }
      seen.add(blueprint.id);
    });
  });


export const outlineDraftSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(4000),
  teachingNorms: teachingNormsSchema,
  versionBlueprints: versionBlueprintListSchema
});

/** 微调幂等凭据（架构决定 #8）：同键同体重放判定，仅存 draft.json，不进 DTO。 */
export const fineTuneRequestStampSchema = z.object({
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128)
});

export const syllabusDraftSchema = outlineDraftSchema.extend({
  courseId: courseIdSchema,
  userBrief: z.string().min(1).max(4000),
  // 生成时使用的参考资料（幂等重放比较 + 微调上下文；有界）
  references: userReferencesSchema.optional(),
  draftRevision: z.number().int().min(0),
  updatedAt: z.string().datetime(),
  lastRequest: fineTuneRequestStampSchema.optional()
});

export const syllabusRevisionContentSchema = z.object({
  description: z.string().min(1).max(4000),
  userBrief: z.string().min(1).max(4000),
  teachingNorms: teachingNormsSchema,
  versionBlueprints: versionBlueprintListSchema,
  references: userReferencesSchema.optional()
});

export const activationIdentitySchema = z.object({
  eventId: z.string().min(1).max(64),
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128),
  targetSyllabusRevisionId: syllabusRevisionIdSchema
});

export const syllabusManifestSchema = z.object({
  schemaVersion: z.literal(1),
  revisionId: z.string().regex(/^rev-\d+$/),
  syllabusRevisionId: syllabusRevisionIdSchema,
  revisionNumber: z.number().int().min(1),
  courseId: courseIdSchema,
  /** 激活时的课程标题（title 属 course.json，但随不可变包留存供崩溃恢复修复）。 */
  courseTitle: z.string().min(1).max(200),
  activation: activationIdentitySchema,
  baseSyllabusRevisionId: syllabusRevisionIdSchema.nullable(),
  activatedAt: z.string().datetime(),
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/)
});

export const syllabusCurrentPointerSchema = z.object({
  syllabusRevisionId: syllabusRevisionIdSchema.nullable(),
  revisionNumber: z.number().int().min(1).nullable(),
  activation: activationIdentitySchema.nullable()
});

export const generateOutlineBodySchema = z.object({
  userBrief: z.string().trim().min(1).max(4000),
  // 有界用户参考资料（B-1 第二层 / spec 2026-09-14）：超限 → 400，在进入服务前拒绝
  references: userReferencesSchema.optional()
});

export const fineTuneBodySchema = z.object({
  feedback: z.string().trim().min(1).max(4000),
  expectedDraftRevision: z.number().int().min(0)
});

export const activateBodySchema = z.object({
  expectedCurrentSyllabusRevisionId: syllabusRevisionIdSchema.nullable(),
  expectedDraftRevision: z.number().int().min(0)
});

// ---- 读边界兼容解析（Task 1：legacy teachingNorms 读取即归一化，不改写历史文件）----

export function parseSyllabusDraft(raw: unknown): SyllabusDraft | null {
  const parsed = syllabusDraftSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function parseSyllabusRevisionContent(raw: unknown): SyllabusRevisionContent | null {
  const parsed = syllabusRevisionContentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
