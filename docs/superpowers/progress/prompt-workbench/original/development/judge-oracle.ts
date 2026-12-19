import { AIGatewayError, aiGatewayConfigFromEnv, HttpAIGateway, type AIGateway } from "file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/ai/ai-gateway.ts";
import { extractJson } from "file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/ai/extract-json.ts";

/** 判定输入：题面 + 参考答案 + 学员原文（+ 快照 manifest 捕获的语言风格，design §13.6）。 */
export interface AnswerJudgeInput {
  prompt: string;
  acceptedValues: string[];
  answer: string;
  /** 快照生成时的 teachingNorms.languageStyle；缺省由提示词回退简体中文。 */
  languageStyle?: string;
}

export interface AnswerJudgeVerdict {
  verdict: "correct" | "incorrect";
  feedback: string;
}

export interface AnswerJudge {
  judge(input: AnswerJudgeInput): Promise<AnswerJudgeVerdict>;
}

/** 导出供提示词契约测试锁定（design 2026-09-22 plan Task 3）。 */
export const JUDGE_SYSTEM_PROMPT = `你是学习系统的简答题裁判。规则引擎已按精确匹配判定该答案「不正确」；你的任务是做语义判定：学员的表述与参考答案在知识上是否等价（同义、口语化、部分表述不规范但含义正确均可判 correct）。

输入会给出：题目、参考答案、学员原文、语言风格。

只输出一个 JSON 对象（无围栏、无解释）：
{"verdict":"correct"|"incorrect","feedback":"..."}

feedback 要求（教练式逐句点评，≤2000 字）：
- 指出学员答案中对的部分（哪怕只有方向对）；
- 纠正错的部分并给出标准表述（参考答案口径）；
- 使用输入给出的「语言风格」行文；未提供时用简体中文；
- 语气参照题面附带的正确/错误反馈文案；不给多轮对话钩子，不反问。`;

const MAX_FEEDBACK_LENGTH = 2000;

/** 解析与校验；不合法 → AIGatewayError(INVALID_RESPONSE)（调用方决定是否重试）。 */
function parseVerdict(raw: string): AnswerJudgeVerdict {
  let parsed: unknown;
  try {
    parsed = extractJson(raw);
  } catch {
    throw new AIGatewayError("INVALID_RESPONSE", "AI 判定输出不是合法 JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AIGatewayError("INVALID_RESPONSE", "AI 判定输出不是对象");
  }
  const { verdict, feedback } = parsed as { verdict?: unknown; feedback?: unknown };
  if (verdict !== "correct" && verdict !== "incorrect") {
    throw new AIGatewayError("INVALID_RESPONSE", `AI 判定 verdict 越界：${String(verdict)}`);
  }
  if (typeof feedback !== "string" || feedback.trim() === "" || feedback.length > MAX_FEEDBACK_LENGTH) {
    throw new AIGatewayError("INVALID_RESPONSE", "AI 判定 feedback 为空或超过 2000 字");
  }
  return { verdict, feedback };
}

/**
 * AI 语义判定（design 2026-09-22 §6.2）：网关调用 + 解析校验；仅解析失败
 * （INVALID_RESPONSE）重试 1 次，网络/超时直接上抛（服务层降级，不在本层重试）。
 * 不进锁、不落盘、不写日志中的学员原文。
 */
export class AiAnswerJudge implements AnswerJudge {
  constructor(private readonly gateway: AIGateway) {}

  async judge(input: AnswerJudgeInput): Promise<AnswerJudgeVerdict> {
    const user = [
      `题目：${input.prompt}`,
      `参考答案（知识口径）：${input.acceptedValues.join("；")}`,
      `学员原文：${input.answer}`,
      `语言风格：${input.languageStyle ?? "简体中文"}`
    ].join("\n");

    let lastError: AIGatewayError | null = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const raw = await this.gateway.complete({ system: JUDGE_SYSTEM_PROMPT, user });
      try {
        return parseVerdict(raw);
      } catch (error) {
        lastError = error instanceof AIGatewayError ? error : new AIGatewayError("INVALID_RESPONSE", "解析失败");
        if (lastError.reason !== "INVALID_RESPONSE") throw lastError;
      }
    }
    throw lastError ?? new AIGatewayError("INVALID_RESPONSE", "AI 判定解析失败");
  }
}

/** env 装配：AI provider 未配置 → null（服务层静默降级为 rule 结果，design §6.4）。 */
export function createAnswerJudgeFromEnv(env: Record<string, string | undefined>): AnswerJudge | null {
  const config = aiGatewayConfigFromEnv(env);
  if (config === null) return null;
  return new AiAnswerJudge(new HttpAIGateway(config));
}

