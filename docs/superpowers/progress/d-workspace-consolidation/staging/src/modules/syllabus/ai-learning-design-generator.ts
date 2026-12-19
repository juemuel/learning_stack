import { compilePromptRequest } from "../prompts/prompt-compiler.js";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, promptText, staticPromptSource, freezePromptSource, type PromptSource, type PromptSnapshot } from "../prompts/prompt-bundle.js";
import { randomUUID } from "node:crypto";
import type { LearningDesignContract } from "../../shared/syllabus-contracts.js";
import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import { extractJson } from "../ai/extract-json.js";
import { formatGroundingForPrompt } from "./grounding.js";
import type { LearningDesignGenerateInput, LearningDesignGenerator } from "./learning-design-generator.js";
import { learningDesignContractSchema } from "./teaching-norms.js";
export const SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "learning-design.system.guidance");

export function materializeLearningDesign(
  parsed: unknown,
  input: LearningDesignGenerateInput,
  snapshot: PromptSnapshot
): LearningDesignContract {
  const grounding = formatGroundingForPrompt(input.references, snapshot);
  // 顶层必须是 Contract 本体，不接受外层包裹。
  if (typeof parsed === "object" && parsed !== null && "contract" in parsed) {
    throw new AIGatewayError("INVALID_RESPONSE", "AI Contract 输出不得包裹在 contract 等外层字段中");
  }
  const contract = learningDesignContractSchema.safeParse(parsed);
  if (!contract.success) {
    const issue = contract.error.issues[0];
    throw new AIGatewayError(
      "INVALID_RESPONSE",
      `AI Contract 输出未通过 Schema 校验：${issue?.path.join(".")} ${issue?.message ?? ""}`
    );
  }
  // Request 与 materialize 使用同一次捕获的资料和 prompt snapshot。
  return {
    ...contract.data,
    grounding: { ...contract.data.grounding, userSources: grounding.sourceLabels }
  };
}

/**
 * 第一阶段 AI 适配器（spec §6.1）：单次 Chat Completions 推导 Contract；输出过
 * Contract Schema——JSON/Schema 失败映射 AIGatewayError(INVALID_RESPONSE)，provider
 * 失败原样上抛（服务层映射 AI_UNAVAILABLE）。参考资料只经 grounding 边界进入 prompt。
 */
export class AiLearningDesignGenerator implements LearningDesignGenerator {
  constructor(private readonly gateway: AIGateway, private readonly promptSource: PromptSource = staticPromptSource()) {}
  freezePrompts(snapshot = this.promptSource.capture(), operationId?:string): AiLearningDesignGenerator { return new AiLearningDesignGenerator(this.gateway, freezePromptSource(this.promptSource,snapshot,operationId)); }

  async generate(input: LearningDesignGenerateInput): Promise<LearningDesignContract> {
    const capturedInput = structuredClone(input);
    const snapshot = this.promptSource.capture();
    const request = compilePromptRequest("learning-design", capturedInput, snapshot);
    const operationId = randomUUID();
    await this.promptSource.recordUse(snapshot, "learning-design", request, operationId);
    const raw = await this.gateway.complete(request);
    let parsed: unknown;
    try {
      parsed = extractJson(raw);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Contract 输出不是合法 JSON");
    }
    return materializeLearningDesign(parsed, capturedInput, snapshot);
  }
}
