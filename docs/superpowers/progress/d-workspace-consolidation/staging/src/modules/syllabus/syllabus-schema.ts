import { runtimeModeSchema } from "../../shared/adaptive-contracts.js";
import { z } from "zod";
import { learningDesignContractSchema, teachingNormsSchema } from "./teaching-norms.js";
import type { SyllabusDraft, SyllabusRevisionContent } from "../../shared/syllabus-contracts.js";

export { teachingNormsSchema };

/** 与 authoring 的 slug 字符集一致（courseId/versionBlueprint id 共用）。 */
export const COURSE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
export const SYLLABUS_REVISION_ID_RE = /^syl-[a-z0-9]{1,40}$/;

export const courseIdSchema = z.string().min(1).max(64).regex(COURSE_ID_RE);
export const syllabusRevisionIdSchema = z.string().regex(SYLLABUS_REVISION_ID_RE);

export const CONTRACT_REVISION_ID_RE = /^ctr-[a-z0-9]{1,40}$/;
export const contractRevisionIdSchema = z.string().regex(CONTRACT_REVISION_ID_RE);
/** 微调幂等凭据（架构决定 #8）：同键同体重放判定，仅存 draft.json，不进 DTO。 */
export const fineTuneRequestStampSchema = z.object({
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128)
});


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

export const syllabusDraftSchema = outlineDraftSchema.extend({
  courseId: courseIdSchema,
  userBrief: z.string().min(1).max(4000),
  // 生成时使用的参考资料（幂等重放比较 + 微调上下文；有界）
  references: userReferencesSchema.optional(),
  draftRevision: z.number().int().min(0),
  updatedAt: z.string().datetime(),
  lastRequest: fineTuneRequestStampSchema.optional(),
  contractRevisionId: contractRevisionIdSchema.optional()
});

export const syllabusRevisionContentSchema = z.object({
  runtimeMode: runtimeModeSchema.optional(),
  description: z.string().min(1).max(4000),
  userBrief: z.string().min(1).max(4000),
  teachingNorms: teachingNormsSchema,
  versionBlueprints: versionBlueprintListSchema,
  references: userReferencesSchema.optional(),
  contractRevisionId: contractRevisionIdSchema.optional()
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
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/),
  contractRevisionId: contractRevisionIdSchema.optional()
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
  expectedDraftRevision: z.number().int().min(0),
  runtimeMode: runtimeModeSchema.optional()
}).strict();

// ---- 自主课程设计（spec 2026-09-21 §6/§13）：CourseSeed / 推断元数据 / Contract 持久化记录 ----


export const courseSeedSchema = z.object({
  seed: z.string().trim().min(1).max(4_000),
  references: userReferencesSchema.optional(),
  source: z.literal("user")
});

export const assumptionSchema = z.object({
  key: z.string().min(1).max(120),
  value: z.string().min(1).max(1_000),
  source: z.enum(["ai-inferred", "project-default", "user-reference", "legacy-data"]),
  confidence: z.enum(["high", "medium", "low"]),
  userCorrectionImpact: z.enum(["local", "contract-wide", "syllabus-wide"])
});

export const contractEvidenceSchema = z.object({
  rulePath: z.string().min(1).max(300),
  source: z.enum(["seed", "reference", "legacy-data", "ai-inferred"]),
  note: z.string().min(1).max(1_000)
});

export const unresolvedItemSchema = z.object({
  key: z.string().min(1).max(120),
  reason: z.string().min(1).max(1_000),
  severity: z.enum(["informational", "needs-confirmation", "blocking"])
});

/** 推断元数据三元组（assumptions/evidence/unresolved）共用数组上限。 */
const assumptionsSchema = z.array(assumptionSchema).max(50);
const evidenceSchema = z.array(contractEvidenceSchema).max(100);
const unresolvedSchema = z.array(unresolvedItemSchema).max(50);

/**
 * Contract 草稿/批准包的 contract 一律走生成边界 schema（策略对象必填）——
 * 本存储只承载新代码写入的数据；旧 teachingNorms 的兼容默认注入在
 * teaching-norms.ts 的读取边界完成，二者不混用。
 */
const evidencePathNormalizationSchema = z.array(z.object({ index: z.number().int().min(0), from: z.string(), to: z.string(), reason: z.literal("verified-contract-prefix") })).max(100);

export const contractDraftRecordSchema = z.object({
  generationResponseRaw: z.string().optional(),
  evidencePathNormalization: evidencePathNormalizationSchema.optional(),
  courseId: courseIdSchema,
  seed: courseSeedSchema,
  draftRevision: z.number().int().min(0),
  contract: learningDesignContractSchema,
  assumptions: assumptionsSchema,
  evidence: evidenceSchema,
  unresolved: unresolvedSchema,
  updatedAt: z.string().datetime(),
  lastRequest: fineTuneRequestStampSchema.optional()
});

export const contractRevisionContentSchema = z.object({
  generationResponseRaw: z.string().optional(),
  evidencePathNormalization: evidencePathNormalizationSchema.optional(),
  seed: courseSeedSchema,
  draftRevision: z.number().int().min(0),
  contract: learningDesignContractSchema,
  assumptions: assumptionsSchema,
  evidence: evidenceSchema,
  unresolved: unresolvedSchema
});

export const contractRevisionManifestSchema = z.object({
  schemaVersion: z.literal(1),
  contractRevisionId: contractRevisionIdSchema,
  courseId: courseIdSchema,
  revisionNumber: z.number().int().min(1),
  approvedAt: z.string().datetime(),
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/)
});

export const contractCurrentPointerSchema = z.object({
  contractRevisionId: contractRevisionIdSchema,
  revisionNumber: z.number().int().min(1)
});

// ---- Contract 流程请求体与批准凭据（Task 3 / spec §7.3、§13.5）----

export const generateContractBodySchema = z.object({
  seed: z.string().trim().min(1).max(4_000),
  references: userReferencesSchema.optional()
});

export const reviseContractBodySchema = z.object({
  feedback: z.string().trim().min(1).max(4_000),
  expectedDraftRevision: z.number().int().min(0)
});

export const approveContractBodySchema = z.object({
  expectedDraftRevision: z.number().int().min(0)
});

export const outlineFromContractBodySchema = z.object({
  contractRevisionId: contractRevisionIdSchema
});

/** approve.json：最近一次批准的幂等凭据与目标身份（重放与崩溃恢复判定）。 */
export const contractApproveStampSchema = z.object({
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128),
  contractRevisionId: contractRevisionIdSchema,
  revisionNumber: z.number().int().min(1)
});

// ---- Contract 生成器输出信封（Task 2 / spec 2026-09-21 §7.1）----

/** AI 推导的中间理解（intent.unresolved 由适配器从顶层 unresolved 折叠，AI 不重复输出）。 */
export const courseIntentCoreSchema = z.object({
  subject: z.string().min(1).max(200),
  inferredGoals: z.array(z.string().min(1).max(300)).max(20),
  inferredLearnerBoundary: z.array(z.string().min(1).max(300)).max(20),
  inferredDomainMode: z.string().min(1).max(120)
});

/** 一次推导的完整输出：intent + contract + 推断元数据三元组。 */
export const contractGeneratorEnvelopeSchema = z.object({
  intent: courseIntentCoreSchema,
  contract: learningDesignContractSchema,
  assumptions: assumptionsSchema,
  evidence: evidenceSchema,
  unresolved: unresolvedSchema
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
