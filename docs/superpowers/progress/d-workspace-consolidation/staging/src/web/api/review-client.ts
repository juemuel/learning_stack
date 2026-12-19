import type { ContentSource } from "../../shared/adaptive-contracts.js";
import { ApiError } from "./authoring-client.js";

/** 复习端 HTTP 客户端（S-D；端点语义见 review-routes）。 */

export interface ReviewSummary {
  courseId: string;
  pending: number;
  due: number;
  mastered: number;
  needsReview: number;
  wrongAnswerOpen: number;
}

export interface ReviewQueueEntryDTO {
  itemId: string;
  questionId: string;
  sourceSnapshotId?: string;
  source?: ContentSource;
  origin: "wrong-answer" | "reviewable";
  status: "pending" | "mastered" | "needs-review";
  passStreak: number;
  nextReviewAt: string;
  question: {
    id: string;
    type: "single-choice" | "multiple-choice" | "short-answer" | "self-check" | "recall-prompt";
    prompt: string;
    knowledgePointIds: string[];
    reviewable: boolean;
    choices?: Array<{ id: string; text: string }>;
    rubric?: string[];
    hints?: string[];
  };
}

export interface ReviewMasteryVersion {
  blueprintId: string;
  total: number;
  mastered: number;
  pending: number;
  needsReview: number;
}

export interface ReviewSessionViewDTO {
  session: {
    reviewSessionId: string;
    courseId: string;
    mode: "review" | "wrong-answer";
    startedAt: string;
    endedAt: string | null;
    items: Array<{
      itemId: string;
      questionId: string;
      sourceSnapshotId?: string;
      source?: ContentSource;
      answered: boolean;
      result: "pass" | "gap-found" | null;
    }>;
  };
  questionItems?: Array<{ itemId: string; source: ContentSource; question: ReviewQueueEntryDTO["question"] }>;
  questions: ReviewQueueEntryDTO["question"][];
}

export interface ReviewAttemptOutcomeDTO {
  result: "pass" | "gap-found";
  judged: string;
  feedback: string;
  nextReviewAt: string;
  sessionEnded: boolean;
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

export interface ReviewClient {
  summary(courseId: string): Promise<ReviewSummary>;
  queue(courseId: string): Promise<ReviewQueueEntryDTO[]>;
  createSession(courseId: string, mode: "review" | "wrong-answer", idempotencyKey: string): Promise<{ created: boolean; session: { reviewSessionId: string } }>;
  getSessionView(reviewSessionId: string): Promise<ReviewSessionViewDTO>;
  submitAttempt(
    reviewSessionId: string,
    itemId: string,
    answer: unknown,
    selfAssessment: "pass" | "gap-found" | null
  ): Promise<ReviewAttemptOutcomeDTO>;
  mastery(courseId: string): Promise<{ courseId: string; versions: ReviewMasteryVersion[] }>;
}

export function createReviewClient(): ReviewClient {
  const esc = encodeURIComponent;
  return {
    summary: (courseId) => request(`/api/review/courses/${esc(courseId)}/summary`),
    queue: async (courseId) => (await request<{ entries: ReviewQueueEntryDTO[] }>(`/api/review/courses/${esc(courseId)}/queue`)).entries,
    createSession: (courseId, mode, key) =>
      request(`/api/review/sessions`, {
        method: "POST",
        headers: { "Idempotency-Key": key, "Content-Type": "application/json" },
        body: JSON.stringify({ courseId, mode })
      }),
    getSessionView: (reviewSessionId) => request(`/api/review/sessions/${esc(reviewSessionId)}`),
    submitAttempt: (reviewSessionId, itemId, answer, selfAssessment) =>
      request(`/api/review/sessions/${esc(reviewSessionId)}/items/${esc(itemId)}/attempts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(selfAssessment === null ? { answer } : { answer, selfAssessment })
      }),
    mastery: (courseId) => request(`/api/courses/${esc(courseId)}/mastery`)
  };
}
