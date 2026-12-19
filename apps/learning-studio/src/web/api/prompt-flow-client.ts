import { z } from "zod";
import { PROMPT_NODE_IDS } from "../../shared/prompt-contracts.js";
import type { FlowActivateInput, FlowPreview, FlowPreviewInput, FlowProcessingPreviewInput, FlowProcessingResult, FlowRestoreInput, FlowRun, FlowSaveDraftInput, FlowStartInput, FlowStepDetail, FlowWorkspace } from "../../shared/prompt-flow-contracts.js";
import { ApiError } from "./authoring-client.js";
import {aiStreamProgressSchema} from '../../shared/ai-stream-progress.js';

const nullableText = z.string().nullable();
const nodeId = z.enum(PROMPT_NODE_IDS);
const flowKind = z.enum(["adaptive-activity", "compat-version"]);
const selector = z.discriminatedUnion("kind", [z.object({ kind: z.literal("index"), value: z.number().int().nonnegative() }), z.object({ kind: z.literal("id"), value: z.string() })]);
const source = z.enum(["flow.seed", "flow.contract", "flow.seedHistory", "empty-reference-set", "empty-summaries", "empty-history"]);
const target = z.enum(["userBrief", "references", "previousSummaries", "history"]);
const transferId = z.enum(["outline-input-transfer", "version-select", "plan-context-transfer", "slot-select", "activity-context-transfer"]);
const safeOp = z.union([z.object({ op: z.literal("map-field"), target, source, pointer: z.string() }), z.object({ op: z.enum(["select-version", "select-slot"]), selector })]);
const transferStep = z.object({ label: z.string(), safeOps: z.array(safeOp) });
const bundle = z.object({ schemaVersion: z.literal(1), steps: z.object({ "outline-input-transfer": transferStep, "version-select": transferStep, "plan-context-transfer": transferStep, "slot-select": transferStep, "activity-context-transfer": transferStep }) });
const revision = z.object({ revisionId: z.string(), transferHash: z.string(), bundle });
const kind = z.enum(["ai", "process", "condition", "gate"]);
const template = z.object({ templateStepId: z.string(), kind, nodeId: nodeId.nullable(), operationId: nullableText, label: z.string(), readonly: z.boolean(), inputDescription: z.string(), outputDescription: z.string() });
const edge = z.object({ edgeId: z.string(), fromTemplateStepId: z.string(), toTemplateStepId: z.string() });
const graph = z.object({ steps: z.array(template), edges: z.array(edge) });
const selected = z.object({ requested: selector, id: nullableText, index: z.number().int().nonnegative().nullable(), total: z.number().int().nonnegative().nullable(), source: z.enum(["generated", "example-seed", "custom-seed"]) });
const selections = z.object({ version: selected, slot: selected, continuationMode: z.enum(["first-slot-only", "independent-seed"]) });
const step = z.object({ streamProgress: aiStreamProgressSchema.optional(), stepId: z.string(), templateStepId: z.string(), kind, nodeId: nodeId.nullable(), operationId: nullableText, status: z.enum(["pending", "running", "succeeded", "failed", "skipped", "seeded"]), reason: nullableText, startedAt: nullableText, finishedAt: nullableText, durationMilliseconds: z.number().nonnegative().nullable(), callStarted: nullableText, inputHash: nullableText, outputHash: nullableText, requestHash: nullableText, responseHash: nullableText, artifactAvailable: z.boolean(), issues: z.array(z.string()) });
const workspaceSchema: z.ZodType<FlowWorkspace> = z.object({ registry: z.object({ "adaptive-activity": graph, "compat-version": graph }), allowedStarts: z.object({ "adaptive-activity": z.array(nodeId), "compat-version": z.array(nodeId) }), defaults: revision, active: revision, draft: revision.nullable(), history: z.array(z.object({ revisionId: z.string(), transferHash: z.string(), createdAt: nullableText, builtin: z.boolean() })), safeOps: z.array(z.object({ templateStepId: transferId, target: target.nullable(), op: z.enum(["map-field", "select-version", "select-slot"]), sources: z.array(z.object({ source, pointer: z.string(), type: z.enum(["string", "references", "summaries", "history"]) })) })), provider: z.object({ configured: z.boolean(), model: nullableText }), workflowVersion: z.string() });
const previewSchema: z.ZodType<FlowPreview> = z.object({ flowKind, startNodeId: nodeId, promptHash: z.string(), transferHash: z.string(), contextSource: z.enum(["example", "custom"]), steps: z.array(template), edges: z.array(edge), maxAICalls: z.number().int().nonnegative(), minAICalls: z.number().int().nonnegative(), versionCount: z.number().int().nonnegative().nullable(), slotCount: z.number().int().nonnegative().nullable(), selections, startContext: z.unknown().refine(value => value !== undefined, "missing validated startContext"), processedSeed: z.unknown(), warnings: z.array(z.string()) });
const processingSchema: z.ZodType<FlowProcessingResult> = z.object({ templateStepId: transferId, status: z.enum(["computed", "deferred"]), input: z.unknown(), output: z.unknown(), inputHash: z.string(), outputHash: nullableText, changes: z.array(z.object({ target: z.string(), source: z.string(), pointer: z.string(), value: z.unknown(), valueHash: z.string() })), requiredSources: z.array(z.string()), warnings: z.array(z.string()) });
const runSchema: z.ZodType<FlowRun> = z.object({ flowId: z.string(), flowKind, startNodeId: nodeId, status: z.enum(["queued", "running", "succeeded", "failed", "interrupted"]), promptHash: z.string(), transferHash: z.string(), executionHash: z.string(), model: nullableText, activeStepId: nullableText, activeEdgeId: nullableText, revision: z.number().int().nonnegative(), maxAICalls: z.number().int().nonnegative(), actualAICalls: z.number().int().nonnegative(), steps: z.array(step), transitions: z.array(z.object({ eventId: z.string(), seq: z.number().int(), edgeId: z.string(), fromStepId: z.string(), toStepId: z.string(), status: z.enum(["entered", "completed", "skipped"]), at: z.string(), reason: nullableText })), contextSource: z.enum(["example", "custom"]), selections, startedAt: nullableText, finishedAt: nullableText, durationMilliseconds: z.number().nonnegative().nullable(), validation: z.object({ scope: z.enum(["single-activity", "one-version"]), structural: z.enum(["passed", "failed", "not-run"]), deterministic: z.enum(["passed", "failed", "not-run"]), semantic: z.literal("not-run"), issues: z.array(z.string()), gateVersion: nullableText, checkedAt: nullableText }), error: z.object({ code: z.string(), stepId: nullableText, message: z.string() }).nullable() });
const detailSchema: z.ZodType<FlowStepDetail> = z.object({ streamProgress: aiStreamProgressSchema.optional(), flowId: z.string(), stepId: z.string(), record: step, input: z.unknown(), output: z.unknown(), request: z.object({ system: z.string(), user: z.string(), providerThinking: z.boolean().optional() }).nullable(), raw: nullableText, callStarted: nullableText, inputHash: z.string(), outputHash: nullableText, requestHash: nullableText, responseHash: nullableText, normalization: z.array(z.unknown()), gate: z.unknown().nullable() });

export interface PromptFlowClient {
  workspace(signal?: AbortSignal): Promise<FlowWorkspace>;
  saveDraft(input: FlowSaveDraftInput): Promise<FlowWorkspace>;
  activate(input: FlowActivateInput): Promise<FlowWorkspace>;
  restore(input: FlowRestoreInput): Promise<FlowWorkspace>;
  preview(input: FlowPreviewInput): Promise<FlowPreview>;
  processingPreview(input: FlowProcessingPreviewInput): Promise<FlowProcessingResult>;
  start(input: FlowStartInput): Promise<FlowRun>;
  cancel?(flowId:string):Promise<FlowRun>;
  get(flowId: string, signal?: AbortSignal): Promise<FlowRun>;
  step(flowId: string, stepId: string, signal?: AbortSignal): Promise<FlowStepDetail>;
}
async function request<T>(path: string, schema: z.ZodType<T>, method = "GET", input?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try { response = await fetch(`/api/prompt-workbench${path}`, { method, signal, headers: { Accept: "application/json", ...(input === undefined ? {} : { "Content-Type": "application/json" }) }, ...(input === undefined ? {} : { body: JSON.stringify(input) }) }); }
  catch (cause) { throw new ApiError(0, null, cause instanceof Error ? cause.message : "网络请求失败"); }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) { const error = z.object({ code: z.string().optional(), message: z.string().optional() }).safeParse(body); throw new ApiError(response.status, error.success ? error.data.code ?? null : null, error.success ? error.data.message ?? `请求失败（HTTP ${response.status}）` : `请求失败（HTTP ${response.status}）`); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(response.status, "INVALID_RESPONSE", "流程服务返回了无效数据，请重新读取。");
  return parsed.data;
}
export function createPromptFlowClient(): PromptFlowClient {
  return {
    workspace: signal => request("/flow-workspace", workspaceSchema, "GET", undefined, signal),
    saveDraft: input => request("/flow-config/draft", workspaceSchema, "PUT", input),
    activate: input => request("/flow-config/activate", workspaceSchema, "POST", input),
    restore: input => request("/flow-config/restore", workspaceSchema, "POST", input),
    preview: input => request("/flow-preview", previewSchema, "POST", input),
    processingPreview: input => request("/flow-processing-preview", processingSchema, "POST", input),
    start: input => request("/flows", runSchema, "POST", input),
    cancel:async id=>{const result=await request(`/flows/${encodeURIComponent(id)}/cancel`,runSchema,'POST',{});if(result.flowId!==id)throw new ApiError(200,'INVALID_RESPONSE','流程身份不匹配');return result;},
    get: async (id, signal) => { const result = await request(`/flows/${encodeURIComponent(id)}`, runSchema, "GET", undefined, signal); if (result.flowId !== id) throw new ApiError(200, "INVALID_RESPONSE", "流程身份不匹配"); return result; },
    step: async (id, stepId, signal) => { const result = await request(`/flows/${encodeURIComponent(id)}/steps/${encodeURIComponent(stepId)}`, detailSchema, "GET", undefined, signal); if (result.flowId !== id || result.stepId !== stepId || result.record.stepId !== stepId) throw new ApiError(200, "INVALID_RESPONSE", "步骤身份不匹配"); return result; }
  };
}
