import type { PromptSnapshot } from "../prompts/prompt-bundle.js";
import type { ContractDraftRecord, CourseSeed } from "../../shared/syllabus-contracts.js";

/**
 * Contract 生成 seam（spec 2026-09-21 §7.1）：从最小 CourseSeed 推导完整
 * ContractDraftRecord（intent 折叠进推断元数据）。实现 = AiContractGenerator
 * （真实 provider，运行默认）与 FakeContractGenerator（仅测试/显式开发模式）。
 *
 * 「初次生成只需要 seed」指用户侧输入；courseId/draftRevision 由服务层组装
 * （课程身份与草稿修订号是存储概念，不属于 AI 推导输入）。
 */
export interface ContractGenerateInput {
  courseId: string;
  draftRevision: number;
  seed: CourseSeed;
  /** 自然语言修改时的现行草稿（随反馈一并重新推导）；初次生成不传。 */
  current?: ContractDraftRecord;
  /** 自然语言修改反馈（可选）。 */
  feedback?: string;
}

export interface ContractGenerator {
  retryFeedback?(message:string):string;
  freezePrompts?(snapshot?:PromptSnapshot): ContractGenerator;
  generate(input: ContractGenerateInput): Promise<ContractDraftRecord>;
}

/**
 * 确定性离线生成器：由 seed 文本组装通用课程设计（字段组齐备、无学科词表、
 * 无运行指令）。仅测试与显式开发模式可用（LEARNING_STUDIO_CONTRACT_GENERATOR=fake
 * 或测试注入）；运行装配绝不回落到它（未配置 provider → null → 503 AI_UNAVAILABLE）。
 */
export class FakeContractGenerator implements ContractGenerator {
  async generate(input: ContractGenerateInput): Promise<ContractDraftRecord> {
    const seedText = input.seed.seed.trim();
    return {
      courseId: input.courseId,
      seed: input.seed,
      draftRevision: input.draftRevision,
      contract: {
        courseMode: "generic-course",
        learnerLevel: "入门（由 AI 推导，可修正）",
        competencyGoal: `能运用「${seedText}」的核心概念完成既定学习任务`,
        competencyVerbs: ["运用", "解释"],
        progression: [
          { stage: "基础", purpose: "建立核心概念", expectedEvidence: ["能复述核心概念"] },
          { stage: "实践", purpose: "形成操作技能", expectedEvidence: ["能独立完成核心练习"] }
        ],
        learningUnit: { label: "版本", rationale: "一个版本一个可独立完成的学习单元", expectedScope: "2-4 个主题" },
        assessment: { purpose: "检验学习目标达成", formats: ["single-choice", "self-check"], relationshipPattern: "activity-end", feedbackMode: "rule" },
        contentPolicy: { requiredSections: ["概念讲解", "示例"], optionalSections: [], excludedSections: [], loadRules: [] },
        interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先完成当前活动再进入下一活动" },
        masteryPolicy: {
          completionEvidence: ["activity-completion"],
          masteryEvidence: ["explicit-review"],
          reviewTrigger: "incorrect-or-low-confidence",
          promotionRule: "completion-does-not-imply-mastery"
        },
        grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" }
      },
      assumptions: [
        { key: "learner-level", value: "入门", source: "project-default", confidence: "low", userCorrectionImpact: "contract-wide" }
      ],
      evidence: [{ rulePath: "competencyGoal", source: "seed", note: "能力目标由 seed 推导" }],
      unresolved: [
        { key: "learner-level", reason: "学习者层级为默认假设，待用户确认", severity: "needs-confirmation" }
      ],
      updatedAt: new Date().toISOString()
    };
  }
}
