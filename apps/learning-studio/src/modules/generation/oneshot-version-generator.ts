import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import { extractJson } from "../ai/extract-json.js";
import type { GeneratedVersionPayload, VersionGenerationStrategy, VersionGenerationContext } from "./version-generator.js";

const SYSTEM_PROMPT = `你是 learning_stack 的版本内容生成器。为给定的一个版本（VersionBlueprint）一次性生成完整学习内容：一组 Activity（每个 Activity 是一个小教学步骤），配合题目与下一版本摘要。

一份 LearningDesignContract（学习设计契约）已经先行推导完成——它是本版内容形态的唯一权威：
- Activity 粒度、教学动作与证据形态服从契约 learningUnit 与 progression（本版对应其相应阶段）；
- 题目形态与挂接关系服从契约 assessment.formats / relationshipPattern / feedbackMode；
- contentBlocks 只包含契约 contentPolicy.requiredSections 或明确 optionalSections 要求的板块类型，
  excludedSections 对应的内容不得出现；未在 loadRules 声明的负载维度不得凭空生成；
- 教学动作以契约 competencyGoal / competencyVerbs 为准（每个 Activity 的完成规则要能证明
  其对应阶段的 expectedEvidence），不得套用与该学科无关的模板（如非语言课不出现词汇/语法、
  非编程课不出现代码块、无实验要求不出现动手步骤）。

只输出一个 JSON 对象（不要 markdown 代码围栏、不要解释文字）：
{ "activities": [...], "questions": [...], "summaryForNextVersion": string }

Activity = { "id": string, "title": string, "kind": string, "purpose": string,
  "contentBlocks": [...], "questionBindings": [...],
  "completionRule": { "type": "required-questions-correct" } | { "type": "content-read" } | { "type": "review-checkpoint" } }

结构规则：
- Activity 按 blueprint.scope 中的章节/主题拆分（id "{bpId}-act-{序号}"），
  title 保留学习者的原章节编号与名称（如 "03. 图形渲染管线详解 · 管线阶段"）。
- 每个 Activity 的 contentBlocks 逐条执行 teachingNorms.interactionRules；
  teachingNorms.requiredContentSections 的每个板块都必须有可识别的对应内容。
- required 绑定只挂 single-choice / multiple-choice / short-answer 判定题；
  self-check / recall-prompt 只能作可选题。
- anchorBlockId 必须指向同一 Activity 内已存在的 blockId；questionId 必须出现在
  questions 数组中；各 id 不得重复。

summaryForNextVersion：30-200 字，回顾本版达成的能力证据（对应契约 competencyGoal 与
本版 expectedEvidence），供下一版本衔接；不要只复述标题。`;



/**
 * OneShot 策略（spec §6.2 第一版实现）：一次请求生成整版内容。经 AIGateway 请求后
 * 只做「能表达为 payload」的最小校验（JSON 可解析、summary 为非空字符串）——完整
 * Schema/引用/自洽校验由机器质量门负责（spec §9.8，不信任上游）。
 * 错误约定（SB-6 Job 层映射）：INVALID_RESPONSE → SCHEMA_FAILED（retryable）；
 * REQUEST_FAILED / BLOCKED_ENDPOINT → AI_UNAVAILABLE（retryable）。
 */
export class OneShotVersionGenerator implements VersionGenerationStrategy {
  constructor(private readonly gateway: AIGateway) {}

  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    const { blueprint, teachingNorms, learningDesign, previousSummaries } = context;
    const user = [
      `blueprint（本版目标，只生成本版内容）：${JSON.stringify(blueprint, null, 2)}`,
      `learningDesign（学习设计契约，内容形态的唯一权威，必须满足）：${JSON.stringify(learningDesign, null, 2)}`,
      `teachingNorms（教学规范，必须满足）：${JSON.stringify(teachingNorms, null, 2)}`,
      previousSummaries.length > 0 ? `之前版本内容摘要（供衔接，不重复其内容）：${previousSummaries.join("；")}` : "",
      `硬性规则：禁止使用 Unit/Lesson/Chapter/Module 等旧术语；内容不得携带布局/CSS 决定；
正确答案必须落在 choices 集合内；全部内容使用学习者的语言风格（teachingNorms.languageStyle）。`
    ]
      .filter((part) => part !== "")
      .join("\n\n");

    const content = await this.gateway.complete({ system: SYSTEM_PROMPT, user });

    let parsed: unknown;
    try {
      parsed = extractJson(content);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出不是合法 JSON");
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出不是 JSON 对象");
    }
    const candidate = parsed as { activities?: unknown; questions?: unknown; summaryForNextVersion?: unknown };
    if (!Array.isArray(candidate.activities) || !Array.isArray(candidate.questions)) {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出缺少 activities/questions 数组");
    }
    if (typeof candidate.summaryForNextVersion !== "string" || candidate.summaryForNextVersion.trim() === "") {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出缺少非空 summaryForNextVersion 字符串");
    }
    // 拆成三文件布局的形状（spec §14.2）：content.json = { activities[] }，questions.json = { questions[] }
    return {
      content: { activities: candidate.activities },
      questions: { questions: candidate.questions },
      summaryForNextVersion: candidate.summaryForNextVersion
    };
  }
}
