import type { AdaptiveLearningView, RuntimeMode } from "../../shared/adaptive-contracts.js";
import type { CompletedVersionDetails, LearningStartResult } from "../../shared/api-contracts.js";
import type {
  ActivityProgressEntry,
  LearningAttemptRecord
} from "../../shared/learning-contracts.js";
import type { ContentBlock } from "../../shared/version-contracts.js";
import { ApiError } from "./authoring-client.js";

/** 学习端 HTTP 客户端（SB-11；端点语义见 learning-routes）。 */

export interface VersionStatus {
  blueprintId: string;
  title: string;
  hasSnapshot: boolean;
  runtimeMode?: RuntimeMode;
  sessionId?: string;
  runId?: string;
  ready?: boolean;
  plannedCount?: number;
  readyCount?: number;
  completedCount?: number;
  completed: boolean;
  /** 生成状态（design 2026-09-24 §5）：hasSnapshot=true 恒为 succeeded；无 Job 无快照 = not-started。 */
  generationStatus: "not-started" | "queued" | "running" | "succeeded" | "failed" | "recovery-required";
  generationJobId?: string;
  generationErrorCode?: string;
}

export interface VersionStatusesResult {
  courseId: string;
  syllabusRevisionId: string;
  versions: VersionStatus[];
}

export interface GenerationJobStatus {
  jobId: string;
  status: "queued" | "running" | "succeeded" | "failed" | "recovery-required";
  errorCode?: string;
  snapshotId?: string | null;
}

export type LearningViewDTO = LegacyLearningViewDTO | AdaptiveLearningView;
export interface AdaptiveActionOptions { key: string; activitySnapshotId: string }
export interface LegacyLearningViewDTO {
  runtimeMode?: "version-snapshot";
  session: {
    sessionId: string;
    courseId: string;
    blueprintId: string;
    snapshotId: string;
    lastActivityId: string;
    activityProgress: ActivityProgressEntry[];
    attempts: LearningAttemptRecord[];
    startedAt: string;
    endedAt: string | null;
  };
  activities: Array<{
    id: string;
    title: string;
    kind: string;
    purpose: string;
    contentBlocks: ContentBlock[];
    questionBindings: Array<{ bindingId: string; questionId: string; placement: unknown; required: boolean; order: number }>;
    completionRule: { type: "required-questions-correct" | "content-read" | "review-checkpoint" };
  }>;
  questions: Array<{
    id: string;
    type: "single-choice" | "multiple-choice" | "short-answer" | "self-check" | "recall-prompt";
    prompt: string;
    knowledgePointIds: string[];
    reviewable: boolean;
    choices?: Array<{ id: string; text: string }>;
    rubric?: string[];
    hints?: string[];
  }>;
}

export interface BlueprintSummary {
  id: string;
  title: string;
  introduction: string;
  learningGoal: string;
  scope: string;
  estimatedStudyTime: string;
  boundaries: { professional: string[]; safety: string[]; copyright: string[] };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers: { Accept: "application/json", ...init?.headers } });
  } catch (cause) {
    throw new ApiError(0, null, cause instanceof Error ? cause.message : "网络请求失败");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown } | null;
    const code = typeof body?.code === "string" ? body.code : null;
    const message = typeof body?.message === "string" && body.message !== "" ? body.message : `请求失败（HTTP ${response.status}）`;
    throw new ApiError(response.status, code, message);
  }
  return (await response.json()) as T;
}

/** 触发/重试是无 body 的 POST：带 Content-Type 会被 Fastify 当空 JSON 拒收。 */
function idempotencyHeaders(key: string): Record<string, string> {
  return { "Idempotency-Key": key };
}

export interface LearningClient {
  getCompletedVersionDetails(courseId: string, blueprintId: string): Promise<CompletedVersionDetails>;
  /** 当前大纲逐版本状态（无快照 → 学习页触发生成；已生成 → 直接进入）。 */
  versionStatuses(courseId: string): Promise<VersionStatusesResult>;
  startGeneration(courseId: string, blueprintId: string, idempotencyKey: string): Promise<{ jobId?: string; snapshotId?: string; status: string }>;
  getJob(courseId: string, jobId: string): Promise<GenerationJobStatus>;
  retryGeneration(courseId: string, jobId: string, idempotencyKey: string): Promise<GenerationJobStatus>;
  createSession(courseId: string, blueprintId: string, idempotencyKey: string): Promise<LearningStartResult>;
  getLearningView(sessionId: string): Promise<LearningViewDTO>;
  completeActivity(sessionId: string, activityId: string, options?: AdaptiveActionOptions): Promise<{ activityId: string; completed: true }>;
  submitAttempt(sessionId: string, bindingId: string, answer: unknown, options?: AdaptiveActionOptions): Promise<{ result: string; feedback: string; activityCompleted: boolean; judgedBy?: string }>;
  continueRun(sessionId: string, key: string): Promise<{ status: string; jobId?: string; errorCode?: string }>;
  completeVersion(sessionId: string, key?: string): Promise<{ completed: true; endedAt: string; nextBlueprintId: string | null }>;
  /** 大纲修订内容（学习页头部展示 blueprint 元信息用）。 */
  getOutlineView(courseId: string): Promise<{ current: { runtimeMode?: RuntimeMode; content: { versionBlueprints: BlueprintSummary[] } } | null; title: string }>;
}

export function createLearningClient(): LearningClient {
  const esc = encodeURIComponent;
  return {
    getCompletedVersionDetails: (courseId, blueprintId) => request(`/api/courses/${esc(courseId)}/versions/${esc(blueprintId)}/details`),
    versionStatuses: (courseId) => request(`/api/courses/${esc(courseId)}/versions`),
    startGeneration: (courseId, blueprintId, key) =>
      request(`/api/courses/${esc(courseId)}/versions/${esc(blueprintId)}/generation`, { method: "POST", headers: idempotencyHeaders(key) }),
    getJob: (courseId, jobId) => request(`/api/courses/${esc(courseId)}/generation-jobs/${esc(jobId)}`),
    retryGeneration: (courseId, jobId, key) =>
      request(`/api/courses/${esc(courseId)}/generation-jobs/${esc(jobId)}/retry`, { method: "POST", headers: idempotencyHeaders(key) }),
    createSession: (courseId, blueprintId, key) =>
      request(`/api/learning/sessions`, {
        method: "POST",
        headers: { ...idempotencyHeaders(key), "Content-Type": "application/json" },
        body: JSON.stringify({ courseId, blueprintId })
      }),
    getLearningView: (sessionId) => request(`/api/learning/sessions/${esc(sessionId)}`),
    completeActivity: (sessionId, activityId, options) =>
      request(`/api/learning/sessions/${esc(sessionId)}/activities/${esc(activityId)}/complete`, {
        method: "POST", ...(options ? { headers: { ...idempotencyHeaders(options.key), "Content-Type": "application/json" }, body: JSON.stringify({ activitySnapshotId: options.activitySnapshotId }) } : {})
      }),
    submitAttempt: (sessionId, bindingId, answer, options) =>
      request(`/api/learning/sessions/${esc(sessionId)}/question-bindings/${esc(bindingId)}/attempts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(options ? idempotencyHeaders(options.key) : {}) },
        body: JSON.stringify({ answer, ...(options ? { activitySnapshotId: options.activitySnapshotId } : {}) })
      }),
    continueRun: (sessionId, key) => request(`/api/learning/sessions/${esc(sessionId)}/continue`, { method: "POST", headers: idempotencyHeaders(key) }),
    completeVersion: (sessionId, key) => request(`/api/learning/sessions/${esc(sessionId)}/complete-version`, { method: "POST", ...(key ? { headers: idempotencyHeaders(key) } : {}) }),
    getOutlineView: (courseId) =>
      request(`/api/authoring/courses/${esc(courseId)}/syllabus`) as Promise<{
        current: { content: { versionBlueprints: BlueprintSummary[] } } | null;
        title: string;
      }>
  };
}
