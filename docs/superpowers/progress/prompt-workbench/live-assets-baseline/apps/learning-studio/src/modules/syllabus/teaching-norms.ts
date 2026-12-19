import { z } from "zod";
import type { LearningDesignContract, TeachingNorms } from "../../shared/syllabus-contracts.js";
import { DEFAULT_INTERACTION_POLICY, DEFAULT_MASTERY_POLICY, withLegacyPolicyDefaults } from "./course-intent.js";

/**
 * 教学规范的兼容边界（spec 2026-09-14 §5.2/§9 + 2026-09-21 §13）：
 * - 规范形态 = `learningDesign`（通用契约，必填）；2026-09-21 起 contract 生成
 *   schema 要求 interactionPolicy/masteryPolicy 必填，**读取**边界对缺失的旧
 *   数据注入固定通用默认值（不改写磁盘）；
 * - 旧形态 = `perInteractionLoad`（语言学习字段）——**读取时归一化**为通用 Contract；
 * - 两者皆无 → schema 拒绝（store fail-closed）。
 */

// ---- 契约 Schema（开放字符串，不做学科枚举/分支，spec §4.3/§5.1）----

export const learningLoadRuleSchema = z.object({
  metric: z.string().min(1).max(120),
  target: z.string().min(1).max(200),
  maximum: z.number().int().min(0).nullable(),
  unit: z.string().min(1).max(60)
});

const stringArray = (max: number) => z.array(z.string().min(1).max(300)).max(max);

export const interactionPolicySchema = z.object({
  pacing: z.string().min(1).max(120),
  attemptBeforeFeedback: z.boolean(),
  progressionRule: z.string().min(1).max(300)
});

export const masteryPolicySchema = z.object({
  completionEvidence: stringArray(20),
  masteryEvidence: stringArray(20),
  reviewTrigger: z.string().min(1).max(300),
  promotionRule: z.string().min(1).max(300)
});

/** 契约核心字段（不含策略对象）：生成 schema（必填）与读取 schema（可选+注入默认）共用。 */
const contractCoreSchema = z.object({
  courseMode: z.string().min(1).max(120),
  learnerLevel: z.string().min(1).max(200),
  competencyGoal: z.string().min(1).max(1000),
  competencyVerbs: stringArray(30),
  progression: z
    .array(
      z.object({
        stage: z.string().min(1).max(200),
        purpose: z.string().min(1).max(1000),
        expectedEvidence: stringArray(30)
      })
    )
    .max(30),
  learningUnit: z.object({
    label: z.string().min(1).max(120),
    rationale: z.string().min(1).max(1000),
    expectedScope: z.string().min(1).max(1000)
  }),
  assessment: z.object({
    purpose: z.string().min(1).max(1000),
    formats: stringArray(30),
    relationshipPattern: z.string().min(1).max(300),
    feedbackMode: z.string().min(1).max(300)
  }),
  contentPolicy: z.object({
    requiredSections: stringArray(50),
    optionalSections: stringArray(50),
    excludedSections: stringArray(50),
    loadRules: z.array(learningLoadRuleSchema).max(30)
  }),
  grounding: z.object({
    userSources: stringArray(50),
    authorityBoundary: z.string().min(1).max(1000),
    freshnessRequirement: z.string().min(1).max(1000)
  })
});

/** 生成边界：策略对象必填——新课程必须由生成器显式返回（spec 2026-09-21 全局约束）。 */
export const learningDesignContractSchema = contractCoreSchema.extend({
  interactionPolicy: interactionPolicySchema,
  masteryPolicy: masteryPolicySchema
});

/** 读取边界：旧数据缺失策略时注入固定通用默认（spec §13；不改写磁盘）。 */
const legacyContractReadSchema = contractCoreSchema
  .extend({
    interactionPolicy: interactionPolicySchema.optional(),
    masteryPolicy: masteryPolicySchema.optional()
  })
  .transform((contract) => withLegacyPolicyDefaults(contract));

export const canonicalTeachingNormsSchema = z.object({
  languageStyle: z.string().min(1).max(200),
  learningDesign: legacyContractReadSchema,
  interactionRules: stringArray(50),
  requiredContentSections: stringArray(50)
});

const legacyTeachingNormsSchema = z.object({
  languageStyle: z.string().min(1).max(200),
  perInteractionLoad: z.object({
    maxNewVocabulary: z.number().int().min(0).max(100),
    maxGrammarPoints: z.number().int().min(0).max(50)
  }),
  interactionRules: stringArray(50),
  requiredContentSections: stringArray(50)
});

/** 旧 perInteractionLoad → 通用 loadRules（等价语义，spec Global Constraints）。 */
function legacyLoadRules(perInteractionLoad: { maxNewVocabulary: number; maxGrammarPoints: number }) {
  return [
    {
      metric: "vocabulary-entry-count",
      target: "vocabulary-grid.entries",
      maximum: perInteractionLoad.maxNewVocabulary,
      unit: "entries"
    },
    {
      metric: "grammar-pattern-count",
      target: "grammar-pattern",
      maximum: perInteractionLoad.maxGrammarPoints,
      unit: "blocks"
    }
  ];
}

/** 旧规范 → 确定性 legacy Contract（占位字段组齐备且确定性，spec §9；策略对象用兼容默认）。 */
function contractFromLegacy(legacy: {
  languageStyle: string;
  perInteractionLoad: { maxNewVocabulary: number; maxGrammarPoints: number };
  interactionRules: string[];
  requiredContentSections: string[];
}): LearningDesignContract {
  return {
    courseMode: "legacy-course",
    learnerLevel: "既有课程（未声明层级）",
    competencyGoal: "按既有课程安排完成既定学习目标",
    competencyVerbs: ["完成"],
    progression: [],
    learningUnit: { label: "版本", rationale: "沿用既有课程结构", expectedScope: "既有课程的版本范围" },
    assessment: {
      purpose: "检验既有课程的阶段学习成果",
      formats: ["single-choice"], // 旧课程无评估形态声明；规则判定的选择题是等价保守默认
      relationshipPattern: "unspecified",
      feedbackMode: "rule"
    },
    contentPolicy: {
      requiredSections: legacy.requiredContentSections,
      optionalSections: [],
      excludedSections: [],
      loadRules: legacyLoadRules(legacy.perInteractionLoad)
    },
    interactionPolicy: { ...DEFAULT_INTERACTION_POLICY },
    masteryPolicy: {
      completionEvidence: [...DEFAULT_MASTERY_POLICY.completionEvidence],
      masteryEvidence: [...DEFAULT_MASTERY_POLICY.masteryEvidence],
      reviewTrigger: DEFAULT_MASTERY_POLICY.reviewTrigger,
      promotionRule: DEFAULT_MASTERY_POLICY.promotionRule
    },
    grounding: { userSources: [], authorityBoundary: "无（历史课程，不追溯）", freshnessRequirement: "无" }
  };
}

/** 兼容归一化入口：规范输入原样返回；旧输入派生 Contract；两者皆无 → 抛描述性错误。 */
export function normalizeTeachingNorms(raw: unknown): TeachingNorms {
  const canonical = canonicalTeachingNormsSchema.safeParse(raw);
  if (canonical.success) return canonical.data;
  const legacy = legacyTeachingNormsSchema.safeParse(raw);
  if (legacy.success) {
    return {
      languageStyle: legacy.data.languageStyle,
      learningDesign: contractFromLegacy(legacy.data),
      interactionRules: legacy.data.interactionRules,
      requiredContentSections: legacy.data.requiredContentSections
    };
  }
  throw new Error(
    `teachingNorms 非法：需要 learningDesign（规范形态）或 perInteractionLoad（旧形态）字段组；` +
      `schema 首个问题：${canonical.error.issues[0]?.path.join(".")} ${canonical.error.issues[0]?.message ?? ""}`
  );
}

/** 读入形态 = 规范 ∪ 旧形态；解析输出统一为规范 TeachingNorms（旧输入就地归一化）。 */
export const teachingNormsSchema = z.union([
  canonicalTeachingNormsSchema,
  legacyTeachingNormsSchema.transform((legacy) => normalizeTeachingNorms(legacy))
]);

/**
 * 指标声明上限的三态查询：
 * - `undefined` = 未声明该指标（门不设限；生成器不得凭空生成该类内容）；
 * - `null` = 声明了但无上限；
 * - 数字 = 硬上限（含 0）。
 */
export function declaredMaximum(
  learningDesign: LearningDesignContract,
  metric: string
): number | null | undefined {
  const rule = learningDesign.contentPolicy.loadRules.find((candidate) => candidate.metric === metric);
  return rule ? rule.maximum : undefined;
}
