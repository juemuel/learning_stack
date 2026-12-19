import { z } from "zod";
import { PROMPT_NODE_IDS, type PromptWorkspace, type PromptPreview, type PromptTrial, type PromptSaveDraftInput, type PromptActivateInput, type PromptRestoreInput, type PromptPreviewInput, type PromptTrialInput } from "../../shared/prompt-contracts.js";
import { ApiError } from "./authoring-client.js";

const nodeId = z.enum(PROMPT_NODE_IDS);
const profile = z.enum(["accepted", "development"]);
const bundle = z.object({ schemaVersion: z.literal(1), baseProfile: profile, requestLayout: z.literal("compact-v1").optional(), texts: z.record(z.string(), z.string()) });
const revision = z.object({ revisionId: z.string(), bundleHash: z.string(), bundle });
const workspaceSchema = z.object({
  nodes: z.array(z.object({ id: nodeId, title: z.string(), purpose: z.string(), condition: z.string(), inputSources: z.array(z.string()), outputDescription: z.string(), retryDescription: z.string(), exampleContext: z.unknown() })).length(PROMPT_NODE_IDS.length),
  edges: z.array(z.object({ from: nodeId, to: nodeId, condition: z.string() })),
  parts: z.array(z.object({ key: z.string(), title: z.string(), editable: z.boolean(), nodeIds: z.array(nodeId), variables: z.array(z.string()) })),
  defaults: revision, active: revision, draft: revision.nullable(),
  history: z.array(z.object({ revisionId: z.string(), bundleHash: z.string(), title: z.string(), sourceCommit: z.string().nullable(), createdAt: z.string().nullable(), baseProfile: profile, builtin: z.boolean() })),
  provider: z.object({ configured: z.boolean(), model: z.string().nullable() })
});
const previewSchema = z.object({ nodeId, bundleHash: z.string(), request: z.object({ system: z.string(), user: z.string(), providerThinking: z.boolean().optional() }), contextSource: z.enum(["example", "custom"]), warnings: z.array(z.string()) });
const trialSchema = z.object({ trialId: z.string(), nodeId, bundleHash: z.string(), requestHash: z.string(), model: z.string().nullable(), contextSource: z.enum(["example", "custom"]), status: z.enum(["queued", "running", "succeeded", "failed"]), startedAt: z.string().nullable(), finishedAt: z.string().nullable(), durationMilliseconds: z.number().nullable(), rawResponse: z.string().nullable(), responseHash: z.string().nullable(), parsedOutput: z.unknown().nullable(), validation: z.object({ status: z.enum(["shape-passed", "shape-failed", "not-run"]), issues: z.array(z.string()) }), error: z.string().nullable() });

export interface PromptClient {
  workspace(): Promise<PromptWorkspace>;
  saveDraft(input: PromptSaveDraftInput): Promise<PromptWorkspace>;
  activate(input: PromptActivateInput): Promise<PromptWorkspace>;
  restore(input: PromptRestoreInput): Promise<PromptWorkspace>;
  preview(input: PromptPreviewInput): Promise<PromptPreview>;
  startTrial(input: PromptTrialInput): Promise<PromptTrial>;
  getTrial(trialId: string): Promise<PromptTrial>;
}
async function request<T>(path: string, schema: z.ZodType<T>, method = "GET", input?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/prompt-workbench${path}`, {
      method, headers: { Accept: "application/json", ...(input === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(input === undefined ? {} : { body: JSON.stringify(input) })
    });
  } catch (error) { throw new ApiError(0, null, error instanceof Error ? error.message : "网络请求失败"); }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = z.object({ code: z.string().optional(), message: z.string().optional() }).safeParse(body);
    throw new ApiError(response.status, error.success ? error.data.code ?? null : null, error.success ? error.data.message ?? `请求失败（HTTP ${response.status}）` : `请求失败（HTTP ${response.status}）`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(response.status, "INVALID_RESPONSE", "工作台服务返回了无效数据，请重新载入。");
  return parsed.data;
}
export function createPromptClient(): PromptClient {
  return {
    workspace: () => request("", workspaceSchema),
    saveDraft: input => request("/draft", workspaceSchema, "PUT", input),
    activate: input => request("/activate", workspaceSchema, "POST", input),
    restore: input => request("/restore", workspaceSchema, "POST", input),
    preview: input => request("/preview", previewSchema, "POST", input),
    startTrial: input => request("/trials", trialSchema, "POST", input),
    getTrial: trialId => request(`/trials/${encodeURIComponent(trialId)}`, trialSchema)
  };
}
