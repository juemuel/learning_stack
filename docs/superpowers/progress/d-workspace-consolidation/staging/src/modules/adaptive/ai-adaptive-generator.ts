import { encodeKnowledgePointTag } from "./knowledge-point-tag-codec.js";
import { compilePromptRequest } from "../prompts/prompt-compiler.js";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, promptText, staticPromptSource, freezePromptSource, type PromptSource, type PromptSnapshot } from "../prompts/prompt-bundle.js";
import { randomUUID } from "node:crypto";
import { validateActivity } from "./adaptive-quality-gate.js";
import { resolveAssessmentQuestionFormats } from "../syllabus/assessment-question-formats.js";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { AIGatewayError, HttpAIGateway, aiGatewayConfigFromEnv, type AIGateway, type AIGatewayRequest } from "../ai/ai-gateway.js";

import type { DraftDiagnostics } from "../prompts/adaptive-request-layouts.js";
import type { PromptNodeId } from "../../shared/prompt-contracts.js";
import { FakeAdaptiveGenerator, type AdaptiveGenerationStrategy, type PlanContext, type ActivityContext, type GeneratedPlan, type GeneratedActivity, type AdaptiveNormalizationChange, type AdaptiveRawCaptureMetadata } from "./adaptive-generator.js";

export const PLAN_SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "activity-plan.system.guidance");
export const ACTIVITY_SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "activity-draft.system.guidance");
export const ACTIVITY_EDITOR_SYSTEM_PROMPT = promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS), "activity-editor.system.guidance");
export function buildPlanRequest(context: PlanContext, snapshot = createPromptSnapshot(DEVELOPMENT_PROMPTS)): AIGatewayRequest { return compilePromptRequest("activity-plan",context,snapshot); }
export function buildActivityRequest(context: ActivityContext, snapshot = createPromptSnapshot(DEVELOPMENT_PROMPTS)): AIGatewayRequest { return compilePromptRequest("activity-draft",context,snapshot); }
export function buildActivityEditorRequest(context: ActivityContext,draft:unknown,originalRequest:AIGatewayRequest,draftDiagnostics?: DraftDiagnostics,snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS)):AIGatewayRequest { return compilePromptRequest("activity-editor",{originalRequest,draft,draftDiagnostics},snapshot); }
export function buildActivityAssessmentReviewRequest(originalRequest:AIGatewayRequest,edited:unknown,snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS)):AIGatewayRequest { return compilePromptRequest("activity-assessment",{originalRequest,edited},snapshot); }
export function needsAssessmentReview(originalRequest: AIGatewayRequest): boolean {
  const frozen = JSON.parse(originalRequest.user);
  return frozen.learningDesign.courseMode === "traditional-symbolic-learning" &&
    [frozen.slot.goal, ...frozen.slot.requiredCoverage].some((text: string) => /分类|编码|关系/.test(text));
}
export function conservedAssessmentFinal(edited: unknown, final: unknown): void {
  const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
  const fields = ["activity", "questions", "coveredGoals", "teachingSummary"];
  const closed = (value: unknown): value is Record<string, unknown> => object(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
  const invalid = "Assessment review changed preserved activity, coverage or question identities, or returned an invalid root";
  if (!closed(edited) || !closed(final) || !Array.isArray(edited.questions) || !Array.isArray(final.questions)) {
    throw new AIGatewayError("INVALID_RESPONSE", invalid);
  }
  const questionIds = (questions: unknown[]): string[] | null => {
    const ids: string[] = [];
    for (const question of questions) {
      if (!object(question) || typeof question.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(question.id)) return null;
      ids.push(question.id);
    }
    return new Set(ids).size === ids.length ? ids : null;
  };
  const editedIds = questionIds(edited.questions);
  const finalIds = questionIds(final.questions);
  if (!editedIds || !finalIds || typeof final.teachingSummary !== "string" ||
    !isDeepStrictEqual(edited.activity, final.activity) || !isDeepStrictEqual(edited.coveredGoals, final.coveredGoals) || !isDeepStrictEqual(editedIds, finalIds)) {
    throw new AIGatewayError("INVALID_RESPONSE", invalid);
  }
}
/** Unlike narrative JSON extraction, malformed outer objects must not yield nested candidates. */
export function parseAdaptiveJson(raw: string): unknown {
  const normalized = raw.replace(/^\uFEFF/, "").trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(normalized);
  return JSON.parse((fenced ? fenced[1]! : normalized).replace(/^\uFEFF/, "").trim());
}
/** Compile only mechanical metadata; content, question identities and grading answers remain untouched. */
export function normalizeActivityOutput(output: unknown): { payload: unknown; changes: AdaptiveNormalizationChange[] } {
  if (!output || typeof output !== "object" || Array.isArray(output)) return { payload: output, changes: [] };
  const object = output as Record<string, unknown>;
  if (!Array.isArray(object.questions)) return { payload: output, changes: [] };
  if (object.questions.length > 500) throw new Error("questions: more than 500 questions");
  const owners = new Map<string, string>();
  const tags = new Map<number, Array<{ original: string; encoded: string }>>();
  // Reserve all unchanged legal IDs before accepting any encoded tag, regardless of question order.
  for (const [index, question] of object.questions.entries()) {
    if (!question || typeof question !== "object" || Array.isArray(question)) continue;
    const ids = (question as Record<string, unknown>).knowledgePointIds;
    const path = `questions[${index}].knowledgePointIds`;
    if (!Array.isArray(ids) || ids.length > 100) throw new Error(path + ": invalid knowledge-point tag array");
    tags.set(index, ids.map((value: unknown, tagIndex: number) => {
      const encoded = encodeKnowledgePointTag(value, `${path}[${tagIndex}]`);
      const original = value as string;
      if (encoded === original) owners.set(original, original);
      return { original, encoded };
    }));
  }
  const changes: AdaptiveNormalizationChange[] = [];
  const record = (change: AdaptiveNormalizationChange): void => {
    if (changes.length >= 500) throw new Error(change.path + ": more than 500 normalization changes");
    changes.push(change);
  };
  const questions = object.questions.map((question: unknown, index) => {
    if (!question || typeof question !== "object" || Array.isArray(question)) return question;
    const fields = question as Record<string, unknown>;
    let next = fields;
    const ids = tags.get(index)!.map(({ original, encoded }, tagIndex) => {
      if (original === encoded) return original;
      const path = `questions[${index}].knowledgePointIds[${tagIndex}]`;
      const owner = owners.get(encoded);
      if (owner !== undefined && owner !== original) throw new Error(path + ": knowledge-point tag collision");
      owners.set(encoded, original);
      record({ path, from: original, to: encoded });
      return encoded;
    });
    if (ids.some((value, tagIndex) => value !== tags.get(index)![tagIndex]!.original)) next = { ...next, knowledgePointIds: ids };
    if (fields.type === "short-answer" && !Object.hasOwn(fields, "aiEnhanceFeedback")) {
      record({ path: `questions[${index}].aiEnhanceFeedback`, from: "missing", to: false });
      next = { ...next, aiEnhanceFeedback: false };
    }
    return next;
  });
  return { payload: changes.length ? { ...object, questions } : output, changes };
}

export class AIAdaptiveGenerator implements AdaptiveGenerationStrategy {
  constructor(
    private readonly gateway: AIGateway,
    private readonly captureRaw: (text: string, metadata?: AdaptiveRawCaptureMetadata) => Promise<void> = async () => { throw new Error("adaptive diagnostic capture is required"); },
    private readonly captureNormalization: (changes: AdaptiveNormalizationChange[]) => Promise<void> = async () => { throw new Error("adaptive normalization diagnostic capture is required"); },
    private readonly promptSource: PromptSource = staticPromptSource()
  ) {}
  freezePrompts(snapshot=this.promptSource.capture()):AIAdaptiveGenerator { return new AIAdaptiveGenerator(this.gateway,this.captureRaw,this.captureNormalization,freezePromptSource(this.promptSource,snapshot)); }
  withCaptureRaw(captureRaw: (text: string, metadata?: AdaptiveRawCaptureMetadata) => Promise<void>, captureNormalization = this.captureNormalization): AIAdaptiveGenerator {
    return new AIAdaptiveGenerator(this.gateway, captureRaw, captureNormalization, this.promptSource);
  }
  private async request<T>(nodeId:PromptNodeId, snapshot:PromptSnapshot, operationId:string, request: AIGatewayRequest, activity = false, phase?: AdaptiveRawCaptureMetadata["phase"], pipelineVersion: AdaptiveRawCaptureMetadata["pipelineVersion"] = "adaptive-ai-editor-v1"): Promise<T> {
    let metadata: AdaptiveRawCaptureMetadata | undefined;
    if (phase) {
      const requestHash = createHash("sha256").update(JSON.stringify(request)).digest("hex");
      if (pipelineVersion === "adaptive-ai-assessment-v2") metadata = { phase, requestHash, pipelineVersion };
      else {
        if (phase === "editor") throw new AIGatewayError("INVALID_RESPONSE", "Legacy pipeline cannot capture an editor phase");
        metadata = { phase, requestHash, pipelineVersion };
      }
    }
    await this.promptSource.recordUse(snapshot,nodeId,request,operationId);
    const raw = await this.gateway.complete(request);
    await this.captureRaw(raw, metadata);
    let parsed: unknown;
    try { parsed = parseAdaptiveJson(raw); }
    catch { throw new AIGatewayError("INVALID_RESPONSE", "Adaptive provider output is not valid JSON"); }
    if (!activity) return parsed as T;
    const normalized = normalizeActivityOutput(parsed);
    if (normalized.changes.length) await this.captureNormalization(normalized.changes);
    return normalized.payload as T;
  }
  plan(context: PlanContext): Promise<GeneratedPlan> { const snapshot=this.promptSource.capture(); const request=buildPlanRequest(structuredClone(context),snapshot); return this.request("activity-plan",snapshot,randomUUID(),request); }
  async generateActivity(context: ActivityContext): Promise<GeneratedActivity> {
    const snapshot=this.promptSource.capture();
    const operationId=randomUUID();
    const originalRequest = buildActivityRequest(structuredClone(context),snapshot);
    const frozenContext = JSON.parse(originalRequest.user) as ActivityContext;
    const reviewAssessment = needsAssessmentReview(originalRequest);
    const pipelineVersion = reviewAssessment ? "adaptive-ai-assessment-v2" : "adaptive-ai-editor-v1";
    const draft = await this.request<unknown>("activity-draft",snapshot,operationId,originalRequest, false, "draft", pipelineVersion);
    const localGate = snapshot.bundle.baseProfile === "development" ? await validateActivity(frozenContext, draft, { published: [], semanticReviewer: null }) : null;
    const draftDiagnostics: DraftDiagnostics | undefined = localGate === null ? undefined : { scope: "local-structure-only", semantic: "not-run", publishedSnapshotsChecked: 0, ok: localGate.ok,
      ...(localGate.ok ? {} : { errorCode: localGate.errorCode, issues: localGate.issues }) };
    const editorRequest = buildActivityEditorRequest(frozenContext, draft, originalRequest, draftDiagnostics,snapshot);
    if (!reviewAssessment) return this.request("activity-editor",snapshot,operationId,editorRequest, true, "final", pipelineVersion);
    const edited = await this.request<unknown>("activity-editor",snapshot,operationId,editorRequest, false, "editor", pipelineVersion);
    const final = await this.request<unknown>("activity-assessment",snapshot,operationId,buildActivityAssessmentReviewRequest(originalRequest, edited,snapshot), false, "final", pipelineVersion);
    conservedAssessmentFinal(edited, final);
    const normalized = normalizeActivityOutput(final);
    if (normalized.changes.length) await this.captureNormalization(normalized.changes);
    return normalized.payload as GeneratedActivity;
  }
}
export function createAdaptiveGeneratorFromEnv(env: Record<string, string | undefined>, promptSource?: PromptSource): AdaptiveGenerationStrategy | null {
  if (env.LEARNING_STUDIO_ADAPTIVE_GENERATOR?.trim() === "fake") return new FakeAdaptiveGenerator();
  const config = aiGatewayConfigFromEnv(env);
  if (!config) return null;
  // Existing transport uses a socket inactivity timeout, not a total wall-clock deadline.
  const adaptiveConfig = env.LEARNING_STUDIO_AI_TIMEOUT_MS?.trim() ? config : { ...config, timeoutMs: 360_000 };
  return new AIAdaptiveGenerator(new HttpAIGateway(adaptiveConfig),undefined,undefined,promptSource);
}
