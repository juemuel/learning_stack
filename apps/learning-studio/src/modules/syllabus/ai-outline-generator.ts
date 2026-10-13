import { compilePromptRequest } from "../prompts/prompt-compiler.js";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, promptText, staticPromptSource, freezePromptSource, type PromptSource, type PromptSnapshot } from "../prompts/prompt-bundle.js";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { OutlineDraft } from "../../shared/syllabus-contracts.js";
import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import { extractJson } from "../ai/extract-json.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import { AiLearningDesignGenerator } from "./ai-learning-design-generator.js";
import { formatGroundingForPrompt } from "./grounding.js";
import type { LearningDesignGenerator } from "./learning-design-generator.js";
import { outlineDraftSchema } from "./syllabus-schema.js";

export const SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "course-outline.system.guidance");


function topLevelShape(value: unknown): string {
  if (Array.isArray(value)) return "数组";
  if (value !== null && typeof value === "object") {
    const keys = Object.keys(value).slice(0, 12);
    return keys.length > 0 ? keys.join(", ") : "空对象";
  }
  return typeof value;
}

export function checkOutlineDraft(parsed:unknown,approvedContract?:OutlineGenerateInput['approvedContract']):OutlineDraft {
    const draft = outlineDraftSchema.safeParse(parsed);
    if (!draft.success) {
      const issue = draft.error.issues[0];
      throw new AIGatewayError(
        "INVALID_RESPONSE",
        `AI 大纲输出未通过 Schema 校验：${issue?.path.join(".")} ${issue?.message ?? ""}（返回字段：${topLevelShape(parsed)}）`
      );
    }
    // 绑定纪律的确定性闭环（2026-10-13 修订）：大纲必须原样内嵌已批准 Contract。
    // 旧实现：转录有任何差异（实测曾仅为契约里一个中文逗号被模型写成句号）即整单拒绝，
    // 烧掉已消耗的 AI 调用并阻塞流程。现改为服务端定稿：模型未抄对时直接以已批准契约
    // 覆盖回嵌字段——「教学规则不得被替换」由构造保证（强于校验模型抄写），漂移降级为
    // 可观测告警；大纲其余字段仍过 schema 与质量门。
    if (approvedContract !== undefined && !isDeepStrictEqual(draft.data.teachingNorms.learningDesign, approvedContract)) {
      const embedded = draft.data.teachingNorms.learningDesign as unknown as Record<string, unknown>;
      const driftedFields = Object.entries(approvedContract as unknown as Record<string, unknown>)
        .filter(([key, value]) => !isDeepStrictEqual(embedded[key], value))
        .map(([key]) => key);
      console.warn(`[outline] 契约转录漂移（服务端已用已批准契约定稿 learningDesign）：${driftedFields.join("、") || "整体差异"}`);
      draft.data.teachingNorms.learningDesign = structuredClone(approvedContract);
    }
    return draft.data;
}

/**
 * 真实 provider 适配（spec §6.1 两阶段，2026-09-14）：第一阶段经同一 AIGateway 推导
 * LearningDesignContract（失败即整体失败，零大纲阶段调用）；第二阶段以完整
 * brief + 契约 + 有界参考资料 + 现行大纲生成整份大纲，输出过 outlineDraftSchema。
 */
export class AiOutlineGenerator implements OutlineGenerator {
  private readonly learningDesign: LearningDesignGenerator;

  constructor(
    private readonly gateway: AIGateway,
    learningDesignGenerator?: LearningDesignGenerator,
    private readonly promptSource: PromptSource = staticPromptSource()
  ) {
    // 同一 AIGateway 装配第一阶段（顺序执行、共享限流预算）
    this.learningDesign = learningDesignGenerator ?? new AiLearningDesignGenerator(gateway, this.promptSource);
  }

  freezePrompts(snapshot = this.promptSource.capture()): AiOutlineGenerator { return new AiOutlineGenerator(this.gateway, this.learningDesign.freezePrompts?.(snapshot) ?? this.learningDesign, freezePromptSource(this.promptSource,snapshot)); }

  async generate(input: OutlineGenerateInput): Promise<OutlineDraft> {
    const snapshot = this.promptSource.capture();
    input = structuredClone(input);
    const operationId = randomUUID();
    const design = this.learningDesign instanceof AiLearningDesignGenerator ? this.learningDesign.freezePrompts(snapshot,operationId) : this.learningDesign.freezePrompts?.(snapshot) ?? this.learningDesign;
    const references = input.references ?? [];
    // Task 4（spec §7.4）：已批准 Contract 在场 → 跳过第一阶段推导，大纲不得重新发明教学规则。
    // 缺席 = shim/legacy 两阶段路径（行为不变）。
    const contract =
      input.approvedContract ??
      (await design.generate({
        userBrief: input.userBrief,
        references,
        current: input.base?.teachingNorms.learningDesign ?? null,
        feedback: input.feedback
      }));

    const request = compilePromptRequest("course-outline", {...input,contract}, snapshot);
    await this.promptSource.recordUse(snapshot,"course-outline",request,operationId);
    const content = await this.gateway.complete(request);

    let parsed: unknown;
    try {
      parsed = extractJson(content);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", "AI 大纲输出不是合法 JSON");
    }
    return checkOutlineDraft(parsed,input.approvedContract);
  }
}
