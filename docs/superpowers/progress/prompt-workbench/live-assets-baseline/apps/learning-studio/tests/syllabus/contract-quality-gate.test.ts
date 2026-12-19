import { describe, expect, it } from "vitest";
import { runContractQualityGate } from "../../src/modules/syllabus/contract-quality-gate.js";
import type { ContractDraftRecord, LearningDesignContract } from "../../src/shared/syllabus-contracts.js";

function makeContract(overrides: Partial<LearningDesignContract> = {}): LearningDesignContract {
  return {
    courseMode: "exam-prep",
    learnerLevel: "中级",
    competencyGoal: "能分析案例并解释判断依据",
    competencyVerbs: ["分析", "解释"],
    progression: [{ stage: "基础", purpose: "建立概念框架", expectedEvidence: ["能复述核心概念"] }],
    learningUnit: { label: "版本", rationale: "按主题聚合", expectedScope: "2-4 个主题" },
    assessment: { purpose: "验证能力达成", formats: ["single-choice"], relationshipPattern: "activity-end", feedbackMode: "rule" },
    contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: [], loadRules: [] },
    interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先完成当前活动再进入下一活动" },
    masteryPolicy: {
      completionEvidence: ["activity-completion"],
      masteryEvidence: ["closed-book-recall"],
      reviewTrigger: "incorrect-or-low-confidence",
      promotionRule: "completion-does-not-imply-mastery"
    },
    grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" },
    ...overrides
  };
}

function makeDraft(overrides: Partial<ContractDraftRecord> = {}): ContractDraftRecord {
  return {
    courseId: "c0123456789abcdef",
    seed: { seed: "创建一门考试类课程", source: "user" },
    draftRevision: 0,
    contract: makeContract(),
    assumptions: [
      { key: "learner-level", value: "中级", source: "ai-inferred", confidence: "high", userCorrectionImpact: "contract-wide" }
    ],
    evidence: [{ rulePath: "competencyGoal", source: "seed", note: "目标由 seed 推导" }],
    unresolved: [{ key: "official-weights", reason: "官方权重未核验", severity: "needs-confirmation" }],
    updatedAt: "2026-09-21T00:00:00.000Z",
    ...overrides
  };
}

describe("runContractQualityGate（Task 2：Contract Draft 确定性质量门）", () => {
  it("自洽草稿 → ok:true 且透传 unresolved（含 needs-confirmation）", () => {
    const draft = makeDraft();
    const result = runContractQualityGate({ draft });
    expect(result).toEqual({ ok: true, issues: [], unresolved: draft.unresolved });
  });

  it("requiredSections 与 excludedSections 冲突 → 拒绝", () => {
    const result = runContractQualityGate({
      draft: makeDraft({
        contract: makeContract({
          contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["案例题组"], loadRules: [] }
        })
      })
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(";")).toContain("案例题组");
  });

  it("competencyGoal 为空 / 不含能力动词 / progression 证据缺失 → 拒绝", () => {
    const noGoal = runContractQualityGate({ draft: makeDraft({ contract: makeContract({ competencyGoal: "完成学习" }) }) });
    expect(noGoal.ok).toBe(false);

    const noEvidence = runContractQualityGate({
      draft: makeDraft({
        contract: makeContract({ progression: [{ stage: "基础", purpose: "建立框架", expectedEvidence: [] }] })
      })
    });
    expect(noEvidence.ok).toBe(false);
    if (!noEvidence.ok) expect(noEvidence.issues.join(";")).toContain("expectedEvidence");
  });

  it("interactionPolicy / masteryPolicy 字段不完整或证据数组为空 → 拒绝", () => {
    const noPacing = runContractQualityGate({
      draft: makeDraft({ contract: makeContract({ interactionPolicy: { pacing: "", attemptBeforeFeedback: true, progressionRule: "x" } }) })
    });
    expect(noPacing.ok).toBe(false);

    const noMasteryEvidence = runContractQualityGate({
      draft: makeDraft({ contract: makeContract({ masteryPolicy: { completionEvidence: ["activity-completion"], masteryEvidence: [], reviewTrigger: "r", promotionRule: "p" } }) })
    });
    expect(noMasteryEvidence.ok).toBe(false);
  });

  it("完成证据与掌握证据完全相同 → 拒绝（完成 ≠ 掌握是通用原则）", () => {
    const same = runContractQualityGate({
      draft: makeDraft({
        contract: makeContract({
          masteryPolicy: {
            completionEvidence: ["activity-completion"],
            masteryEvidence: ["activity-completion"],
            reviewTrigger: "r",
            promotionRule: "p"
          }
        })
      })
    });
    expect(same.ok).toBe(false);
    if (!same.ok) expect(same.issues.join(";")).toContain("掌握");
  });

  it("低置信度假设未以同 key 暴露为 needs-confirmation/blocking unresolved → 拒绝", () => {
    const result = runContractQualityGate({
      draft: makeDraft({
        assumptions: [{ key: "official-weights", value: "权重假设", source: "ai-inferred", confidence: "low", userCorrectionImpact: "contract-wide" }],
        unresolved: [{ key: "official-weights", reason: "x", severity: "informational" }]
      })
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(";")).toContain("official-weights");

    // 同 key + needs-confirmation → 通过
    const surfaced = runContractQualityGate({
      draft: makeDraft({
        assumptions: [{ key: "official-weights", value: "权重假设", source: "ai-inferred", confidence: "low", userCorrectionImpact: "contract-wide" }],
        unresolved: [{ key: "official-weights", reason: "x", severity: "needs-confirmation" }]
      })
    });
    expect(surfaced.ok).toBe(true);
  });

  it("blocking unresolved → 质量门失败（不得进入确认流程）", () => {
    const result = runContractQualityGate({
      draft: makeDraft({ unresolved: [{ key: "subject-identity", reason: "课程主题无法确定", severity: "blocking" }] })
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(";")).toContain("blocking");
  });

  it("旧聊天运行指令/文件协议污染 → 拒绝（通用黑名单，不识别学科）", () => {
    const withCommand = runContractQualityGate({
      draft: makeDraft({ contract: makeContract({ competencyGoal: "能执行 /course 命令管理学习文件" }) })
    });
    expect(withCommand.ok).toBe(false);

    const withFileProtocol = runContractQualityGate({
      draft: makeDraft({ contract: makeContract({ learnerLevel: "按 course-state.json 声明的模式" }) })
    });
    expect(withFileProtocol.ok).toBe(false);

    const withAgentRole = runContractQualityGate({
      draft: makeDraft({ contract: makeContract({ learnerLevel: "你现在是 learning_stack 项目中的 AI 课程教练" }) })
    });
    expect(withAgentRole.ok).toBe(false);
  });

  it("evidence.rulePath 锚点不属于 Contract 顶层字段 → 拒绝（防幻觉路径）", () => {
    const result = runContractQualityGate({
      draft: makeDraft({ evidence: [{ rulePath: "nonexistentField.deep", source: "seed", note: "n" }] })
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(";")).toContain("nonexistentField");
  });

  it("Intent mode 与 Contract mode 差异不进入 issues（由生成器记为 informational unresolved）", () => {
    // gate 输入只有 draft；mode 差异在生成阶段已折叠进 unresolved，这里验证 informational 项不影响 ok
    const result = runContractQualityGate({
      draft: makeDraft({
        unresolved: [{ key: "domain-mode-mismatch", reason: "inferredDomainMode(theory) ≠ courseMode(exam-prep)", severity: "informational" }]
      })
    });
    expect(result.ok).toBe(true);
  });
});
