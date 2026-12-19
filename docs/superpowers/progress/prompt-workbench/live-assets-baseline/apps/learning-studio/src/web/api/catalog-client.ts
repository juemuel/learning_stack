import type { CourseSummary, ImportWarning } from "../../shared/api-contracts.js";

/** Error thrown for non-2xx API responses; carries the HTTP status and server error code. */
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

async function parseErrorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown };
    return typeof body.code === "string" ? body.code : null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { Accept: "application/json", ...init?.headers }
    });
  } catch (cause) {
    throw new ApiError(0, null, cause instanceof Error ? cause.message : "网络请求失败");
  }

  if (!response.ok) {
    const code = await parseErrorCode(response);
    throw new ApiError(response.status, code, `请求失败（HTTP ${response.status}${code ? ` · ${code}` : ""}）`);
  }

  return (await response.json()) as T;
}

export interface CatalogClient {
  listCourses(): Promise<{ courses: CourseSummary[]; scannedAt: string }>;
  getCourse(courseId: string): Promise<{ course: CourseSummary; warnings: ImportWarning[] }>;
  scanImports(): Promise<{ dryRun: true; courses: CourseSummary[]; warnings: ImportWarning[] }>;
}

export function createCatalogClient(): CatalogClient {
  return {
    listCourses: () => request("/api/courses"),
    getCourse: (courseId: string) => request(`/api/courses/${encodeURIComponent(courseId)}`),
    scanImports: () => request("/api/authoring/imports", { method: "POST" })
  };
}
