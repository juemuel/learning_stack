import type { PromptSnapshot } from "../prompts/prompt-bundle.js";
import { compilePromptRequest } from "../prompts/prompt-compiler.js";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, promptText, staticPromptSource, freezePromptSource, type PromptSource } from "../prompts/prompt-bundle.js";
import { randomUUID } from "node:crypto";
import { AIGatewayError, aiGatewayConfigFromEnv, HttpAIGateway, type AIGateway } from "../ai/ai-gateway.js";
import { extractJson } from "../ai/extract-json.js";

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
  freezePrompts?(snapshot?:PromptSnapshot): AnswerJudge;
  judge(input: AnswerJudgeInput): Promise<AnswerJudgeVerdict>;
}

/** 导出供提示词契约测试锁定（design 2026-09-22 plan Task 3）。 */
export const JUDGE_SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "answer-judge.system.guidance");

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
  constructor(private readonly gateway: AIGateway, private readonly promptSource: PromptSource = staticPromptSource()) {}
  freezePrompts(snapshot = this.promptSource.capture()): AiAnswerJudge { return new AiAnswerJudge(this.gateway, freezePromptSource(this.promptSource,snapshot)); }

  async judge(input: AnswerJudgeInput): Promise<AnswerJudgeVerdict> {
    const snapshot = this.promptSource.capture();
    const request = compilePromptRequest("answer-judge", structuredClone(input), snapshot);
    const operationId = randomUUID();
    let lastError: AIGatewayError | null = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      await this.promptSource.recordUse(snapshot, "answer-judge", request, operationId);
      const raw = await this.gateway.complete(request);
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
export function createAnswerJudgeFromEnv(env: Record<string, string | undefined>, promptSource?: PromptSource): AnswerJudge | null {
  const config = aiGatewayConfigFromEnv(env);
  if (config === null) return null;
  return new AiAnswerJudge(new HttpAIGateway(config),promptSource);
}
