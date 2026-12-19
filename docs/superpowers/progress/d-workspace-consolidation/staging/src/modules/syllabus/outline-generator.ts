import type { PromptSnapshot } from "../prompts/prompt-bundle.js";
import type { LearningDesignContract, OutlineDraft, TeachingNorms, UserReference } from "../../shared/syllabus-contracts.js";

/**
 * 大纲生成 seam（架构决定 #7）。首次生成 base=null；NL 微调携带完整现行大纲
 * base（draft 或当前激活修订），生成器整份再生并保留用户已认可路线的稳定
 * blueprint id（spec §5.5）。实现：AiOutlineGenerator（真实 provider，运行默认）
 * 与 FakeOutlineGenerator（仅测试/显式开发模式，LEARNING_STUDIO_OUTLINE_GENERATOR=fake 或测试注入）。
 */
export interface OutlineGenerateInput {
  userBrief: string;
  /** 微调时 = 现行整份大纲（OutlineDraft）；首次生成 = null。 */
  base: OutlineDraft | null;
  /** NL 微调反馈（可选）。 */
  feedback?: string;
  /** 有界用户参考资料（spec 2026-09-14 §6.1：只来自请求输入，经 grounding 边界进入两段 prompt）。 */
  references?: UserReference[];
  /**
   * 已批准 Contract（spec 2026-09-21 §7.4，正式路径必传）：大纲必须原样内嵌该
   * 契约，不得重新推导或替换教学规则。缺席 = shim/legacy 两阶段路径（行为不变）。
   */
  approvedContract?: LearningDesignContract;
}

export interface OutlineGenerator {
  freezePrompts?(snapshot?:PromptSnapshot): OutlineGenerator;
  generate(input: OutlineGenerateInput): Promise<OutlineDraft>;
}

const MAX_TITLE_LENGTH = 40;

/** seed/brief → 课程壳标题（单行、≤40 字）；Contract 阶段与大纲阶段共用同一规则。 */
export function titleFromBrief(userBrief: string): string {
  const singleLine = userBrief.replace(/\s+/g, " ").trim();
  if (singleLine.length <= MAX_TITLE_LENGTH) return singleLine;
  return `${singleLine.slice(0, MAX_TITLE_LENGTH - 1)}…`;
}

const DEFAULT_NORMS: TeachingNorms = {
  languageStyle: "简体中文讲解；术语首次出现给出简短解释",
  learningDesign: {
    courseMode: "generic-course",
    learnerLevel: "入门",
    competencyGoal: "完成本课程既定的学习目标",
    competencyVerbs: ["完成", "运用"],
    progression: [
      { stage: "基础", purpose: "建立核心概念", expectedEvidence: ["能复述核心概念"] },
      { stage: "实践", purpose: "形成操作技能", expectedEvidence: ["能独立完成核心练习"] },
      { stage: "综合", purpose: "检验综合运用", expectedEvidence: ["能完成综合任务"] }
    ],
    learningUnit: { label: "版本", rationale: "一个版本一个可独立完成的学习单元", expectedScope: "2-4 个章节主题" },
    assessment: {
      purpose: "检验各版本学习目标达成",
      formats: ["single-choice", "short-answer", "self-check", "recall-prompt"],
      relationshipPattern: "activity-end",
      feedbackMode: "rule"
    },
    contentPolicy: {
      requiredSections: ["概念讲解", "示例", "小结"],
      optionalSections: [],
      excludedSections: [],
      loadRules: [] // 通用 Contract 不内置词汇/语法负载（学科负载由 AI 按需推导，2026-09-14 spec）
    },
    interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "完成当前活动后进入下一活动" },
    masteryPolicy: {
      completionEvidence: ["activity-completion"],
      masteryEvidence: ["closed-book-recall", "new-case-application"],
      reviewTrigger: "incorrect-or-low-confidence",
      promotionRule: "completion-does-not-imply-mastery"
    },
    grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" }
  },
  interactionRules: ["先讲清概念，再给示例", "每个示例附逐步解析", "每段只引入少量新内容，控制单次负载"],
  requiredContentSections: ["概念讲解", "示例", "小结"]
};

/**
 * 确定性离线生成器：固定 3 条路线（v1/v2/v3），仅 course 级 title/description 与
 * v1 导言嵌入 userBrief；微调 = 反馈并入 description（保留稳定 id）。
 * approvedContract 存在时原样内嵌为 teachingNorms.learningDesign（Task 4 绑定纪律）。
 * **仅测试与显式开发模式可用**（LEARNING_STUDIO_OUTLINE_GENERATOR=fake 或 buildServer outlineGenerator
 * 注入）；运行装配绝不回落到它（未配置 provider → null → 503 AI_UNAVAILABLE）。
 */
export class FakeOutlineGenerator implements OutlineGenerator {
  async generate(input: OutlineGenerateInput): Promise<OutlineDraft> {
    if (input.base === null) {
      const outline = buildFirstOutline(input.userBrief);
      if (input.approvedContract === undefined) return outline;
      // 绑定路径：契约内嵌为教学权威，requiredContentSections 由契约推导（与真实生成器同规则）
      const contract = input.approvedContract;
      return {
        ...outline,
        teachingNorms: {
          ...outline.teachingNorms,
          learningDesign: contract,
          requiredContentSections: [...contract.contentPolicy.requiredSections]
        }
      };
    }
    return applyFeedback(input.base, input.feedback?.trim() ?? "");
  }
}

function buildFirstOutline(userBrief: string): OutlineDraft {
  const brief = userBrief.trim();
  const description =
    `围绕「${brief}」的入门学习计划。` +
    `本课程先建立最核心的概念与术语，再用刻意练习打磨关键技能，` +
    `最后在综合场景中检验并巩固掌握程度，形成一条完整的进阶路线。`;
  return {
    title: titleFromBrief(brief),
    description,
    teachingNorms: DEFAULT_NORMS,
    versionBlueprints: [
      {
        id: "v1",
        title: "基础概念与术语",
        introduction: `为「${brief}」的学习建立地基：先用平实的语言讲清最核心的概念、术语与它们之间的关系，让你知道整个课程在说什么。`,
        learningGoal: "能用自己的话复述本课程核心概念与术语，并说明它们之间的主要关系。",
        scope: "课程范围内的基础概念、关键术语及其关系梳理。",
        estimatedStudyTime: "约 1–2 课时",
        boundaries: { professional: [], safety: [], copyright: [] }
      },
      {
        id: "v2",
        title: "核心技能实践",
        introduction: "把 v1 的概念落成可操作的核心技能：通过示范与刻意练习，完成第一轮能看见成果的实践。",
        learningGoal: "能独立完成一轮与课程目标直接相关的核心练习，并在关键处说明每一步的理由。",
        scope: "直接支撑课程目标的 2–3 个核心技能及其组合运用。",
        estimatedStudyTime: "约 2–3 课时",
        boundaries: { professional: [], safety: [], copyright: [] }
      },
      {
        id: "v3",
        title: "综合应用与回顾",
        introduction: "在综合场景中检验掌握程度：把已学概念与技能连成一条完整链路，并做一次回顾式复习。",
        learningGoal: "能综合运用前两段所学完成一个完整的综合任务，并用回顾清单确认已掌握内容。",
        scope: "跨 v1/v2 知识的综合任务与总结回顾。",
        estimatedStudyTime: "约 1–2 课时",
        boundaries: { professional: [], safety: [], copyright: [] }
      }
    ]
  };
}

/** 微调（Fake 语义，仅测试/开发）：保留整份大纲与稳定 id，把反馈并入 description。 */
function applyFeedback(base: OutlineDraft, feedback: string): OutlineDraft {
  if (feedback === "") return base;
  return {
    ...base,
    description: `${base.description}\n\n依据反馈微调：${feedback}`
  };
}
