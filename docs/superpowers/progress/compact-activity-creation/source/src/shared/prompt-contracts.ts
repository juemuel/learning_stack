/** Fixed creation nodes. Configuration edits never add calls or change routing. */
export const PROMPT_NODE_IDS = ["course-contract", "learning-design", "course-outline", "version-content", "activity-plan", "activity-draft", "activity-editor", "activity-assessment", "answer-judge"] as const;
export type PromptNodeId = (typeof PROMPT_NODE_IDS)[number];
export type PromptProfile = "accepted" | "development";
export interface PromptBundle { schemaVersion: 1; baseProfile: PromptProfile; requestLayout?: "compact-v1"; texts: Record<string, string>; }
export interface PromptRevision { revisionId: string; bundleHash: string; bundle: PromptBundle; }
export interface PromptNodeDescriptor { id: PromptNodeId; title: string; purpose: string; condition: string; inputSources: string[]; outputDescription: string; retryDescription: string; exampleContext: unknown; }
export interface PromptEdge { from: PromptNodeId; to: PromptNodeId; condition: string; }
export interface PromptPartDescriptor { key: string; title: string; editable: boolean; nodeIds: PromptNodeId[]; variables: string[]; }
export interface PromptRevisionSummary { revisionId: string; bundleHash: string; title: string; sourceCommit: string | null; createdAt: string | null; baseProfile: PromptProfile; builtin: boolean; }
export interface PromptWorkspace { nodes: PromptNodeDescriptor[]; edges: PromptEdge[]; parts: PromptPartDescriptor[]; defaults: PromptRevision; active: PromptRevision; draft: PromptRevision | null; history: PromptRevisionSummary[]; provider: { configured: boolean; model: string | null }; }
export interface PromptRequest { system: string; user: string; providerThinking?: boolean; }
export interface PromptPreview { nodeId: PromptNodeId; bundleHash: string; request: PromptRequest; contextSource: "example" | "custom"; warnings: string[]; }
export interface PromptTrial { trialId: string; nodeId: PromptNodeId; bundleHash: string; requestHash: string; model: string | null; contextSource: "example" | "custom"; status: "queued" | "running" | "succeeded" | "failed"; startedAt: string | null; finishedAt: string | null; durationMilliseconds: number | null; rawResponse: string | null; responseHash: string | null; parsedOutput: unknown | null; validation: { status: "shape-passed" | "shape-failed" | "not-run"; issues: string[] }; error: string | null; }
export interface PromptSaveDraftInput { expectedDraftRevisionId: string | null; bundle: PromptBundle; }
export interface PromptActivateInput { expectedDraftRevisionId: string; expectedActiveRevisionId: string; }
export interface PromptRestoreInput { expectedDraftRevisionId: string | null; revisionId: string; }
export interface PromptPreviewInput { nodeId: PromptNodeId; bundle: PromptBundle; context?: unknown; }
export interface PromptTrialInput extends PromptPreviewInput { clientRequestId: string; }
