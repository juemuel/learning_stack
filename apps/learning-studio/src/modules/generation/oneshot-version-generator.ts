import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import type { GeneratedVersionPayload, VersionGenerationStrategy, VersionGenerationContext } from "./version-generator.js";

const SYSTEM_PROMPT = `你是课程 Version 内容生成器。只输出一个 JSON 对象（不要 markdown 代码围栏、不要解释文字）：
{
  "activities": [ Activity... ],
  "questions": [ Question... ],
  "summaryForNextVersion": string
}
Activity 结构：
{ "id": string, "title": string, "kind": string, "purpose": string,
  "contentBlocks": [ ContentBlock... ], "questionBindings": [ QuestionBinding... ],
  "completionRule": { "type": "required-questions-correct" } | { "type": "content-read" } | { "type": "review-checkpoint" } }
ContentBlock 为封闭类型联合，每块含稳定 blockId，常用载荷：
heading{level,text} / prose{paragraphs[]} / list{ordered,items[]} / callout{tone,text} / summary{points[]}
以及学科块：vocabulary-grid{entries:[{term,reading?,meaning}]} / kana-grid{cells:[{kana,romaji}]} /
grammar-pattern{pattern,explanation,examples[]} / dialogue-table{lines:[{speaker,text}]} / reading-passage{paragraphs[]}。
Question 为封闭类型联合，公共字段 { id, prompt, feedback:{correct,incorrect}, knowledgePointIds[], reviewable }：
single-choice{choices:[{id,text}],correctChoiceId} / multiple-choice{choices,correctChoiceIds} /
short-answer{accepted:{normalize:"trim"|"trim-lower"|"none",values[]},aiEnhanceFeedback} /
self-check{rubric[]} / recall-prompt{hints[]}。
QuestionBinding：{ bindingId, questionId, placement:"activity-end"|{anchorBlockId}, required, order }。

硬性规则：
- 只覆盖用户给出的这一版（blueprint）的内容；id 前缀用 blueprint id（如 "v1-act-1"、"v1-q-1"），快照内唯一。
- 含 required:true binding 的 Activity 必须 completionRule:"required-questions-correct"，且 required binding 只能指向
  single-choice/multiple-choice/short-answer 判定题；content-read/review-checkpoint 的 Activity 只能挂可选题。
- anchorBlockId 必须指向同一 Activity 内已存在的 blockId；questionId 必须出现在 questions 数组中。
- 遵守 teachingNorms 的负载上限与必备内容板块；尊重 blueprint.boundaries（专业/安全/版权）。
- 内容不得携带任何布局/CSS 决定；不得输出学习目标之外的承诺。`;

/** 剥掉可能的 markdown 代码围栏后解析 JSON。 */
function extractJson(content: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(content);
  const raw = (fenced ? fenced[1] : content).trim();
  return JSON.parse(raw);
}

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
    const { blueprint, teachingNorms, previousSummaries } = context;
    const user = [
      `blueprint（本版目标，只生成本版内容）：${JSON.stringify(blueprint, null, 2)}`,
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
