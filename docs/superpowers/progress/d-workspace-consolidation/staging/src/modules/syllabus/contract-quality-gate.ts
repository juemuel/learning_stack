import { contractPathExists } from "./contract-evidence-paths.js";
import type { ContractDraftRecord, UnresolvedItem } from "../../shared/syllabus-contracts.js";

/**
 * Contract Draft 级确定性质量门（Task 2 / spec 2026-09-21 §7.2）：
 * 只校验 Contract Draft 自身——字段完整性、策略一致性、来源诊断与运行指令污染；
 * 与 runLearningDesignQualityGate 分工：后者保留在 Version/大纲上下文，负责
 * Contract 与 VersionBlueprint/内容/Activity evidence/loadRules 的一致性。
 *
 * 跨学科原则：不识别学科名称、不维护学科词表（模板污染由 Task 6 夹具验收）。
 * 黑名单是旧聊天运行协议的**通用字面特征**（命令/文件/角色），与学科无关。
 */

export interface ContractGateInput {
  draft: ContractDraftRecord;
}

export type ContractGateResult =
  | { ok: true; issues: []; unresolved: UnresolvedItem[] }
  | { ok: false; issues: string[] };

const isBlank = (value: string | undefined | null) => (value ?? "").trim() === "";

const SEVERITY_RANK: Record<UnresolvedItem["severity"], number> = {
  informational: 0,
  "needs-confirmation": 1,
  blocking: 2
};

/** 旧 Prompt 的通用运行指令特征（design §4.2 边界清单的字面锚点，非学科词表）。 */
const RUNTIME_INSTRUCTION_MARKERS = ["/course", "course-state.json", "AI 课程教练", "learning_stack 项目中的"];

const CONTRACT_TOP_LEVEL_FIELDS = new Set([
  "courseMode",
  "learnerLevel",
  "competencyGoal",
  "competencyVerbs",
  "progression",
  "learningUnit",
  "assessment",
  "contentPolicy",
  "interactionPolicy",
  "masteryPolicy",
  "grounding"
]);

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((entry) => collectStrings(entry, out));
  else if (typeof value === "object" && value !== null) Object.values(value).forEach((entry) => collectStrings(entry, out));
}

const sameStringList = (a: string[], b: string[]) => a.length === b.length && a.every((value, index) => value === b[index]);

export function runContractQualityGate(input: ContractGateInput): ContractGateResult {
  const issues: string[] = [];
  const { contract, assumptions, evidence, unresolved } = input.draft;

  // 1. 能力目标与动词（可观察性）
  if (isBlank(contract.competencyGoal)) {
    issues.push("competencyGoal 为空：必须给出可观察的能力目标");
  } else if (contract.competencyVerbs.length === 0) {
    issues.push("competencyVerbs 为空：至少声明一个能力动词");
  } else if (!contract.competencyVerbs.some((verb) => contract.competencyGoal.includes(verb))) {
    issues.push(`competencyGoal 不含任何声明的能力动词（${contract.competencyVerbs.join("/")}）`);
  }

  // 2. progression 每阶段目的与证据
  contract.progression.forEach((stage, index) => {
    if (isBlank(stage.stage)) issues.push(`progression[${index}].stage 为空`);
    if (isBlank(stage.purpose)) issues.push(`progression[${index}].purpose 为空`);
    if (stage.expectedEvidence.length === 0 || stage.expectedEvidence.every((item) => isBlank(item))) {
      issues.push(`progression[${index}].expectedEvidence 为空：每阶段必须声明可观察证据`);
    }
  });

  // 3. 学习单位与评估完整性
  if (isBlank(contract.learningUnit.label) || isBlank(contract.learningUnit.rationale) || isBlank(contract.learningUnit.expectedScope)) {
    issues.push("learningUnit 字段不完整（label/rationale/expectedScope 均必填）");
  }
  if (isBlank(contract.assessment.purpose) || isBlank(contract.assessment.relationshipPattern) || isBlank(contract.assessment.feedbackMode)) {
    issues.push("assessment 字段不完整（purpose/relationshipPattern/feedbackMode 均必填）");
  }
  if (contract.assessment.formats.length === 0) {
    issues.push("assessment.formats 为空：至少声明一种评估形态");
  }

  // 4. 策略对象完整性（spec 2026-09-21 §13：新 Contract 必填且非空）
  if (isBlank(contract.interactionPolicy.pacing) || isBlank(contract.interactionPolicy.progressionRule)) {
    issues.push("interactionPolicy 字段不完整（pacing/progressionRule 均必填）");
  }
  if (
    contract.masteryPolicy.completionEvidence.length === 0 ||
    contract.masteryPolicy.masteryEvidence.length === 0 ||
    isBlank(contract.masteryPolicy.reviewTrigger) ||
    isBlank(contract.masteryPolicy.promotionRule)
  ) {
    issues.push("masteryPolicy 字段不完整（completionEvidence/masteryEvidence/reviewTrigger/promotionRule 均必填且证据非空）");
  }

  // 5. 完成 ≠ 掌握（通用教学原则，不依赖学科）
  if (sameStringList(contract.masteryPolicy.completionEvidence, contract.masteryPolicy.masteryEvidence)) {
    issues.push("masteryPolicy.completionEvidence 与 masteryEvidence 完全相同：完成证据必须弱于掌握证据");
  }

  // 6. required/excluded 冲突
  for (const section of contract.contentPolicy.requiredSections) {
    if (contract.contentPolicy.excludedSections.includes(section)) {
      issues.push(`contentPolicy.requiredSections 与 excludedSections 冲突：${section}`);
    }
  }

  // 7. 低置信度假设必须显式暴露（design §7.2：模型猜测不得伪装成已核验事实）
  for (const assumption of assumptions) {
    if (assumption.confidence !== "low") continue;
    const surfaced = unresolved.some(
      (item) => item.key === assumption.key && SEVERITY_RANK[item.severity] >= SEVERITY_RANK["needs-confirmation"]
    );
    if (!surfaced) {
      issues.push(`低置信度假设 ${assumption.key} 未在 unresolved 中以同 key 声明为 needs-confirmation/blocking`);
    }
  }

  // 8. blocking unresolved 阻断确认流程
  for (const item of unresolved) {
    if (item.severity === "blocking") {
      issues.push(`存在 blocking 未解决项（${item.key}）：${item.reason}`);
    }
  }

  // 9. evidence 锚点防幻觉：rulePath 必须锚定 Contract 顶层字段
  for (const entry of evidence) {
    const anchor = entry.rulePath.split(/[.[]/, 1)[0];
    if (!CONTRACT_TOP_LEVEL_FIELDS.has(anchor)) {
      issues.push(`evidence.rulePath 锚点非法（${entry.rulePath}）：必须指向 Contract 顶层字段`);
    } else if (!contractPathExists(contract, entry.rulePath)) {
      issues.push(`evidence.rulePath 未指向实际字段（${entry.rulePath}）`);
    }
  }

  // 10. 旧聊天运行指令/文件协议污染（通用字面特征，扫描全部字符串叶）
  const strings: string[] = [];
  collectStrings(contract, strings);
  assumptions.forEach((assumption) => strings.push(assumption.value));
  evidence.forEach((entry) => strings.push(entry.note));
  unresolved.forEach((item) => strings.push(item.reason));
  for (const marker of RUNTIME_INSTRUCTION_MARKERS) {
    const hit = strings.find((value) => value.includes(marker));
    if (hit !== undefined) {
      issues.push(`检测到旧聊天运行指令污染（${marker}）：${hit.slice(0, 80)}`);
    }
  }

  return issues.length === 0 ? { ok: true, issues: [], unresolved } : { ok: false, issues };
}
