import { compilePromptRequest } from "../prompts/prompt-compiler.js";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, promptText, staticPromptSource, freezePromptSource, type PromptSource, type PromptSnapshot } from "../prompts/prompt-bundle.js";
import { randomUUID } from "node:crypto";
import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import { extractJson } from "../ai/extract-json.js";
import type { GeneratedVersionPayload, VersionGenerationStrategy, VersionGenerationContext } from "./version-generator.js";
import type { AIStreamProgress } from "../../shared/ai-stream-progress.js";

/**
 * INVALID_RESPONSE 的失败诊断（2026-12-20 真实 provider 验收：整版生成以「缺少
 * activities/questions 数组」失败后无从判断是截断还是形状不符）。只含形状与规模，
 * 不含模型正文——extractJson 对不配平的输出会退回某个配平的嵌套对象，截断与
 * 「模型给了别的形状」在这里表现为不同的顶层键。
 */
function describeShape(parsed: unknown): string {
  if (parsed === null || typeof parsed !== "object") return `解析结果为 ${parsed === null ? "null" : typeof parsed}`;
  if (Array.isArray(parsed)) return `解析结果为数组（${parsed.length} 项）`;
  const keys = Object.keys(parsed as Record<string, unknown>);
  return keys.length === 0 ? "解析结果为空对象" : `顶层键 ${keys.slice(0, 12).join("/")}${keys.length > 12 ? "/…" : ""}（共 ${keys.length} 个）`;
}

function describeOutput(content: string, progress: AIStreamProgress | undefined): string {
  const finish = progress?.finishReason ? `，finish_reason=${progress.finishReason}` : "";
  return `模型输出 ${content.length} 字符${finish}`;
}

export function materializeVersionPayload(parsed:unknown,output = ""):GeneratedVersionPayload {
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new AIGatewayError("INVALID_RESPONSE", `AI Version 输出不是 JSON 对象（${describeShape(parsed)}${output ? `；${output}` : ""}）`);
    }
    const candidate = parsed as { activities?: unknown; questions?: unknown; summaryForNextVersion?: unknown };
    if (!Array.isArray(candidate.activities) || !Array.isArray(candidate.questions)) {
      throw new AIGatewayError("INVALID_RESPONSE", `AI Version 输出缺少 activities/questions 数组（${describeShape(parsed)}${output ? `；${output}` : ""}）`);
    }
    if (typeof candidate.summaryForNextVersion !== "string" || candidate.summaryForNextVersion.trim() === "") {
      throw new AIGatewayError("INVALID_RESPONSE", `AI Version 输出缺少非空 summaryForNextVersion 字符串${output ? `（${output}）` : ""}`);
    }
    // 拆成三文件布局的形状（spec §14.2）：content.json = { activities[] }，questions.json = { questions[] }
    return {
      content: { activities: candidate.activities },
      questions: { questions: candidate.questions },
      summaryForNextVersion: candidate.summaryForNextVersion
    };
}

/**
 * 导出供提示词契约测试锁定：真实 provider 的输出必须精确落进 contentSchema 的
 * 判别联合——提示词若不枚举全部合法 type 与必填字段，模型必然自造形状并被质量门
 * 拒绝（2026-09-15 真实主链验收发现，SCHEMA_FAILED）。
 */
export const SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "version-content.system.guidance");



/**
 * OneShot 策略（spec §6.2 第一版实现）：一次请求生成整版内容。经 AIGateway 请求后
 * 只做「能表达为 payload」的最小校验（JSON 可解析、summary 为非空字符串）——完整
 * Schema/引用/自洽校验由机器质量门负责（spec §9.8，不信任上游）。
 * 错误约定（SB-6 Job 层映射）：INVALID_RESPONSE → SCHEMA_FAILED（retryable）；
 * REQUEST_FAILED / BLOCKED_ENDPOINT → AI_UNAVAILABLE（retryable）。
 */
export class OneShotVersionGenerator implements VersionGenerationStrategy {
  constructor(private readonly gateway: AIGateway, private readonly promptSource: PromptSource = staticPromptSource()) {}
  freezePrompts(snapshot = this.promptSource.capture()): OneShotVersionGenerator { return new OneShotVersionGenerator(this.gateway, freezePromptSource(this.promptSource,snapshot)); }

  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    const snapshot = this.promptSource.capture();
    const request = compilePromptRequest("version-content", structuredClone(context), snapshot);
    const operationId = randomUUID();
    await this.promptSource.recordUse(snapshot, "version-content", request, operationId);
    let progress: AIStreamProgress | undefined;
    const content = await this.gateway.complete(request, { onProgress: (value) => { progress = value; } });
    const output = describeOutput(content, progress);

    let parsed: unknown;
    try {
      parsed = extractJson(content);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", `AI Version 输出不是合法 JSON（${output}）`);
    }
    return materializeVersionPayload(parsed, output);
  }
}
