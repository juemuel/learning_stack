import type { AuthoringCourseSummary } from "../../shared/api-contracts.js";
import type { CourseDraft, CreateCourseInput } from "../../shared/authoring-contracts.js";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers: { Accept: "application/json", ...init?.headers } });
  } catch (cause) {
    throw new ApiError(0, null, cause instanceof Error ? cause.message : "网络请求失败");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
    throw new ApiError(response.status, typeof body?.code === "string" ? body.code : null, `请求失败（HTTP ${response.status}）`);
  }
  return (await response.json()) as T;
}

function idempotencyHeaders(key: string): Record<string, string> {
  return { "Idempotency-Key": key, "Content-Type": "application/json" };
}

export interface AuthoringClient {
  createCourse(body: CreateCourseInput, idempotencyKey: string): Promise<CourseDraft>;
  listCourses(): Promise<AuthoringCourseSummary[]>;
  getDraft(courseId: string): Promise<CourseDraft>;
  saveDraft(courseId: string, draftRevision: number, body: { title?: string; description?: string; modules?: CourseDraft["modules"] }): Promise<CourseDraft>;
  mount(courseId: string, lessonId: string, assetId: string, draftRevision: number): Promise<CourseDraft>;
  unmount(courseId: string, lessonId: string, draftRevision: number): Promise<CourseDraft>;
  rebase(courseId: string, draftRevision: number): Promise<CourseDraft>;
  validate(courseId: string): Promise<{ valid: boolean; errors: Array<{ code: string; message: string }> }>;
  publish(courseId: string, body: { draftRevision: number; expectedPublishedRevisionId: string | null }, idempotencyKey: string): Promise<{ revisionId: string; publishedAt: string }>;
  rollback(courseId: string, fromRevisionId: string, idempotencyKey: string): Promise<{ revisionId: string }>;
  revisions(courseId: string): Promise<{ revisions: Array<{ revisionId: string; publishedAt: string }>; current: string | null }>;
}

export function createAuthoringClient(): AuthoringClient {
  const esc = encodeURIComponent;
  return {
    createCourse: (body, key) => request(`/api/authoring/courses`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify(body) }),
    listCourses: async () => (await request<{ courses: AuthoringCourseSummary[] }>(`/api/authoring/courses`)).courses,
    getDraft: async (courseId) => (await request<{ draft: CourseDraft }>(`/api/authoring/courses/${esc(courseId)}/draft`)).draft,
    saveDraft: (courseId, draftRevision, body) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftRevision, ...body }) }),
    mount: (courseId, lessonId, assetId, draftRevision) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft/mount`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lessonId, assetId, draftRevision }) }),
    unmount: (courseId, lessonId, draftRevision) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft/lessons/${esc(lessonId)}/content`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftRevision }) }),
    rebase: (courseId, draftRevision) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft/rebase`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftRevision }) }),
    validate: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/validate`, { method: "POST" }),
    publish: (courseId, body, key) => request(`/api/authoring/courses/${esc(courseId)}/publish`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify(body) }),
    rollback: (courseId, fromRevisionId, key) => request(`/api/authoring/courses/${esc(courseId)}/rollback`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ fromRevisionId }) }),
    revisions: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/revisions`)
  };
}
