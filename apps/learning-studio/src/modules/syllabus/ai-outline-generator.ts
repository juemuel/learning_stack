import type { OutlineDraft } from "../../shared/syllabus-contracts.js";
import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import { outlineDraftSchema } from "./syllabus-schema.js";

const SYSTEM_PROMPT = `你是课程大纲设计师。只输出一个 JSON 对象（不要 markdown 代码围栏、不要解释文字），结构如下：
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
硬性规则：
- title ≤ 40 字；versionBlueprints 给 3–6 条，id 依次为 "v1"、"v2"…（小写 slug，不得重复、不得重排已有路线）。
- versionBlueprints 只描述「这一版学什么 / 学习目标 / 范围 / 边界」，不得包含任何具体教学内容、题目、活动、页面结构（这些由后续版本生成决定）。
- teachingNorms 是 course 级教学规范（如何教），不规定教什么、教几段。`;

/** 剥掉可能的 markdown 代码围栏后解析 JSON。 */
function extractJson(content: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(content);
  const raw = (fenced ? fenced[1] : content).trim();
  return JSON.parse(raw);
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
      throw new AIGatewayError("INVALID_RESPONSE", `AI 大纲输出未通过 Schema 校验：${issue?.path.join(".")} ${issue?.message ?? ""}`);
    }
    return draft.data;
  }
}
