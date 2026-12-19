import type { LearningDesignContract, UnresolvedItem } from "../../shared/syllabus-contracts.js";

export type { Assumption, ContractDraftRecord, ContractEvidence, CourseSeed, UnresolvedItem } from "../../shared/syllabus-contracts.js";

/**
 * CourseIntent（spec 2026-09-21 §6.2）：AI 从 Seed 推导的中间理解，不直接作为
 * 课程权威数据。inferredDomainMode 只是解释标签——与 Contract.courseMode 的差异
 * 只产生 unresolved 诊断，绝不触发服务分支（spec §13.4）。
 */
export interface CourseIntent {
  subject: string;
  inferredGoals: string[];
  inferredLearnerBoundary: string[];
  inferredDomainMode: string;
  unresolved: UnresolvedItem[];
}

/**
 * legacy 兼容默认值（spec 2026-09-21 §13 裁定）：只在读取边界为缺失字段的
 * 旧数据合成，通用且不含学科词表；新课程必须由 Contract Generator 显式返回
 * 策略对象，不得依赖这组默认。
 */
export const DEFAULT_INTERACTION_POLICY = {
  pacing: "stepwise",
  attemptBeforeFeedback: false,
  progressionRule: "complete-current-activity-before-next"
} as const;

export const DEFAULT_MASTERY_POLICY = {
  completionEvidence: ["activity-completion"],
  masteryEvidence: ["explicit-review"],
  reviewTrigger: "incorrect-or-low-confidence",
  promotionRule: "completion-does-not-imply-mastery"
} as const;

type PolicyOptionalContract = Pick<Partial<LearningDesignContract>, "interactionPolicy" | "masteryPolicy">;

/** 读取边界归一化：缺失的策略字段注入固定默认值（数组返回新鲜副本，不共享引用）。 */
export function withLegacyPolicyDefaults<T extends PolicyOptionalContract>(contract: T): T & Required<PolicyOptionalContract> {
  return {
    ...contract,
    interactionPolicy: contract.interactionPolicy ?? { ...DEFAULT_INTERACTION_POLICY },
    masteryPolicy:
      contract.masteryPolicy ?? {
        completionEvidence: [...DEFAULT_MASTERY_POLICY.completionEvidence],
        masteryEvidence: [...DEFAULT_MASTERY_POLICY.masteryEvidence],
        reviewTrigger: DEFAULT_MASTERY_POLICY.reviewTrigger,
        promotionRule: DEFAULT_MASTERY_POLICY.promotionRule
      }
  };
}

/**
 * Intent mode 与 Contract mode 差异 → informational unresolved 项（不硬失败，
 * spec §13.4）。mode 一致时返回 null。
 */
export function domainModeUnresolved(intent: Pick<CourseIntent, "inferredDomainMode">, contract: Pick<LearningDesignContract, "courseMode">): UnresolvedItem | null {
  if (intent.inferredDomainMode === contract.courseMode) return null;
  return {
    key: "domain-mode-mismatch",
    reason: `CourseIntent.inferredDomainMode（${intent.inferredDomainMode}）与 LearningDesignContract.courseMode（${contract.courseMode}）不一致；两者均为解释标签，仅记录诊断`,
    severity: "informational"
  };
}
