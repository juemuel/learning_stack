import type { OutlineDraft } from "../../shared/syllabus-contracts.js";
import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import { outlineDraftSchema } from "./syllabus-schema.js";

const SYSTEM_PROMPT = `你是 learning_stack 的课程大纲设计师。学习者会用自然语言描述想学的内容——有时是一句话，有时是完整的大纲草稿（含阶段与章节列表）。你的任务：把它结构化为课程大纲 JSON。

只输出一个 JSON 对象（不要 markdown 代码围栏、不要解释文字），结构如下：
{
  "title": string,
  "description": string,
  "teachingNorms": {
    "languageStyle": string,
    "perInteractionLoad": { "maxNewVocabulary": number, "maxGrammarPoints": number },
    "interactionRules": string[],
    "requiredContentSections": string[]
  },
  "versionBlueprints": [
    { "id": string, "title": string, "introduction": string, "learningGoal": string, "scope": string,
      "estimatedStudyTime": string, "boundaries": { "professional": string[], "safety": string[], "copyright": string[] } }
  ]
}

输出前自检：顶层必须包含 title、description、teachingNorms、versionBlueprints 四个字段，
不得包裹在 outline、course 或 data 等其他字段中，也不能省略任何字段。

结构规则：
- title ≤ 40 字；id 依次为 "v1"、"v2"…（小写 slug，不得重复、微调时不得重排已有路线）。
- 版本粒度：一个版本 = 一个可独立完成的学习单元（约数小时，覆盖 2-4 个章节主题）。
  完整课程通常 8-20 个版本；学习者按"阶段"组织大纲时，把每个阶段拆分为更细的版本
  （阶段名作为版本 title 的前缀，如 "内功篇 03 · 渲染管线"），阶段本身不单独立版本。
- estimatedStudyTime 以小时/天计（如 "3-4 小时"），不按周。
- 学习者给了详细大纲草稿：忠实保留其阶段划分与章节要点，章节要点连同原编号写进
  各版本 scope；不得丢弃、合并或重排学习者明确列出的阶段。
- versionBlueprints 只描述「这一版学什么 / 学习目标 / 范围 / 边界」，不得包含任何具体
  教学内容、题目、代码、活动结构（这些由版本内容生成决定）。

teachingNorms 规则：
- languageStyle 与示例风格跟随学习者输入。
- perInteractionLoad 按学科密度估计（如语言类每次 5-15 个新词；技术类每次 1-2 个新概念工具）。
- interactionRules 必须把以下教学动作写为显式规则（版本内容生成会逐条执行）：
  "以故事或实际问题开场" / "一次只呈现一个小代码块或概念块" /
  "新概念与新工具首次出现时立即解释" / "每个概念后给出一个可动手的小实验" /
  "示例必须可运行并解释为什么这么写"。
- requiredContentSections 按学科列出每个活动的必备板块（如技术类："实际问题引入",
  "概念讲解", "示例代码", "小实验", "检查点小结"）。

边界规则：
- 学习者声明的工作规则（技术栈约定、伦理要求、经典原文使用限制等）分别写进
  teachingNorms.interactionRules 与各版本 boundaries。
- 医疗 / 法律 / 财务 / 命理心理等敏感主题：boundaries.safety 必须包含
  "内容为学习与象征性分析，不构成专业建议；避免绝对化与宿命论表达"。`;

/** 剥掉可能的 markdown 代码围栏后解析 JSON。 */
export function extractJson(content: string): unknown {
  const normalized = content.replace(/^\uFEFF/, "").trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(normalized);
  const raw = (fenced ? fenced[1] : normalized).trim().replace(/^\uFEFF/, "");
  try {
    return JSON.parse(raw);
  } catch (directError) {
    // Some OpenAI-compatible providers add a short preamble or suffix around
    // the JSON despite the prompt. Recover one balanced object without
    // relaxing the schema validation that follows this parser.
    for (let start = raw.indexOf("{"); start >= 0; start = raw.indexOf("{", start + 1)) {
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let index = start; index < raw.length; index += 1) {
        const character = raw[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (character === "\\") escaped = true;
          else if (character === '"') inString = false;
          continue;
        }
        if (character === '"') {
          inString = true;
          continue;
        }
        if (character === "{") depth += 1;
        if (character === "}") {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(raw.slice(start, index + 1));
            } catch {
              break;
            }
          }
        }
      }
    }
    throw directError;
  }
}

function topLevelShape(value: unknown): string {
  if (Array.isArray(value)) return "数组";
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value).slice(0, 12);
    return keys.length > 0 ? keys.join(", ") : "空对象";
  }
  return typeof value;
}

/**
 * 真实 provider 适配（spec §5.1/§5.5，S-A 运行默认）：经 AIGateway 请求整份大纲，
 * 输出必须通过 outlineDraftSchema 校验；任何失败抛 AIGatewayError（服务层映射
 * 503 AI_UNAVAILABLE）。微调 = 完整现行大纲 + 反馈进 prompt，整份再生。
 */
export class AiOutlineGenerator implements OutlineGenerator {
  constructor(private readonly gateway: AIGateway) {}

  async generate(input: OutlineGenerateInput): Promise<OutlineDraft> {
    const user =
      input.base === null
        ? `学习者目标：${input.userBrief}\n请生成整份课程大纲草案。`
        : `学习者目标：${input.userBrief}\n现行完整大纲（JSON）：\n${JSON.stringify(input.base, null, 2)}\n微调反馈：${input.feedback ?? ""}\n请结合完整大纲上下文重新生成整份大纲：保留仍然成立的路线及其 id（稳定、不重排），按反馈调整其余内容；输出同结构 JSON。`;

    const content = await this.gateway.complete({ system: SYSTEM_PROMPT, user });

    let parsed: unknown;
    try {
      parsed = extractJson(content);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", "AI 大纲输出不是合法 JSON");
    }
    const draft = outlineDraftSchema.safeParse(parsed);
    if (!draft.success) {
      const issue = draft.error.issues[0];
      throw new AIGatewayError(
        "INVALID_RESPONSE",
        `AI 大纲输出未通过 Schema 校验：${issue?.path.join(".")} ${issue?.message ?? ""}（返回字段：${topLevelShape(parsed)}）`
      );
    }
    return draft.data;
  }
}
