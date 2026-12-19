import { compilePromptRequest } from "../prompts/prompt-compiler.js";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, promptText, staticPromptSource, freezePromptSource, type PromptSource, type PromptSnapshot } from "../prompts/prompt-bundle.js";
import { randomUUID } from "node:crypto";
import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import { extractJson } from "../ai/extract-json.js";
import { domainModeUnresolved } from "./course-intent.js";
import type { ContractGenerateInput, ContractGenerator } from "./contract-generator.js";
import { formatGroundingForPrompt } from "./grounding.js";
import { contractGeneratorEnvelopeSchema } from "./syllabus-schema.js";
import type { ContractDraftRecord } from "../../shared/syllabus-contracts.js";

import { normalizeContractEvidencePaths } from "./contract-evidence-paths.js";

export const SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "course-contract.system.guidance");

export function materializeContractDraft(parsed:unknown,input:ContractGenerateInput,raw?:string):ContractDraftRecord {
    const envelope = contractGeneratorEnvelopeSchema.safeParse(parsed);
    if (!envelope.success) {
      const issue = envelope.error.issues[0];
      throw new AIGatewayError(
        "INVALID_RESPONSE",
        `AI Contract Draft 输出未通过 Schema 校验：${issue?.path.join(".")} ${issue?.message ?? ""}`
      );
    }

    const { intent, contract, assumptions, evidence, unresolved } = envelope.data;
    const pathResult = normalizeContractEvidencePaths(contract, evidence);
    const modeDiff = domainModeUnresolved(intent, contract);
    const mergedUnresolved =
      modeDiff !== null && !unresolved.some((item) => item.key === modeDiff.key) ? [...unresolved, modeDiff] : unresolved;

    return {
      ...(raw === undefined ? {} : { generationResponseRaw: raw }),
      courseId: input.courseId,
      seed: input.seed,
      draftRevision: input.draftRevision,
      contract,
      assumptions,
      evidence: pathResult.evidence,
      evidencePathNormalization: pathResult.changes,
      unresolved: mergedUnresolved,
      updatedAt: new Date().toISOString()
    };
}

/**
 * AI Contract 推导适配器（Task 2 / spec §7.1）：单次 Chat Completions 输出完整
 * 信封；JSON/Schema 失败映射 AIGatewayError(INVALID_RESPONSE)，provider 失败
 * 原样上抛（服务层映射 AI_UNAVAILABLE）。intent 与 contract 的 mode 差异在
 * 适配器内折叠为 informational unresolved（spec §13.4），不失败、不分支。
 */
export class AiContractGenerator implements ContractGenerator {
  constructor(private readonly gateway: AIGateway, private readonly promptSource: PromptSource = staticPromptSource()) {}
  freezePrompts(snapshot = this.promptSource.capture()): AiContractGenerator { return new AiContractGenerator(this.gateway, freezePromptSource(this.promptSource,snapshot,randomUUID())); }

  retryFeedback(message:string):string { return promptText(this.promptSource.capture(),"shared.contract-retry.guidance",{message}); }
  async generate(input: ContractGenerateInput): Promise<ContractDraftRecord> {
    const snapshot = this.promptSource.capture();
    input = structuredClone(input);
    const request = compilePromptRequest("course-contract", structuredClone(input), snapshot);
    const operationId = randomUUID();
    await this.promptSource.recordUse(snapshot, "course-contract", request, operationId);
    const raw = await this.gateway.complete(request);
    let parsed: unknown;
    try {
      parsed = extractJson(raw);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Contract Draft 输出不是合法 JSON");
    }
    return materializeContractDraft(parsed,input,raw);
  }
}
