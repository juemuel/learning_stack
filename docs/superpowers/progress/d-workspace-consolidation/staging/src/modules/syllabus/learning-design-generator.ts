import type { PromptSnapshot } from "../prompts/prompt-bundle.js";
import type { LearningDesignContract, UserReference } from "../../shared/syllabus-contracts.js";

/**
 * 学习设计契约生成 seam（spec 2026-09-14 §6.1 第一阶段）：根据用户目标与可选
 * 参考资料推导 LearningDesignContract。实现 = AiLearningDesignGenerator（真实
 * provider，运行默认）；Reviewer 语义审查（§8.3）仅留接口 seam，本切片不实现。
 */
export interface LearningDesignGenerateInput {
  userBrief: string;
  /** 有界的用户参考资料（经 grounding 边界渲染后进入 prompt）。 */
  references: UserReference[];
  /** 微调时 = 当前生效 Contract（随反馈一并重新推导）；初次生成 = null。 */
  current: LearningDesignContract | null;
  /** NL 微调反馈（可选）。 */
  feedback?: string;
}

export interface LearningDesignGenerator {
  freezePrompts?(snapshot?:PromptSnapshot): LearningDesignGenerator;
  generate(input: LearningDesignGenerateInput): Promise<LearningDesignContract>;
}
