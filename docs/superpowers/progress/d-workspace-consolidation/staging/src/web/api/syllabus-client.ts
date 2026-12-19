import type { RuntimeMode } from "../../shared/adaptive-contracts.js";
import type {
  ActivateSyllabusResult,
  AiCourseSummaryRow,
  ApprovedContractDTO,
  ContractDraftDTO,
  GenerateOutlineResult,
  SyllabusCourseOverviewDTO
} from "../../shared/syllabus-contracts.js";
import { ApiError } from "./authoring-client.js";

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

export interface SyllabusClient {
  generate(userBrief: string, idempotencyKey: string): Promise<GenerateOutlineResult>;
  /** 自主课程设计（spec 2026-09-21 §7）：一句 seed → Contract Draft（唯一必填输入）。 */
  generateContract(seed: string, idempotencyKey: string): Promise<{ courseId: string; contractDraft: ContractDraftDTO }>;
  getContract(courseId: string): Promise<ContractDraftDTO | ApprovedContractDTO>;
  reviseContract(courseId: string, feedback: string, expectedDraftRevision: number, idempotencyKey: string): Promise<ContractDraftDTO>;
  approveContract(courseId: string, expectedDraftRevision: number, idempotencyKey: string): Promise<ApprovedContractDTO>;
  /** 正式大纲生成：只消费已批准 Contract。 */
  generateOutlineFromContract(courseId: string, contractRevisionId: string, idempotencyKey: string): Promise<GenerateOutlineResult>;
  getOverview(courseId: string): Promise<SyllabusCourseOverviewDTO>;
  /** 微调也走 Idempotency-Key（spec §14.3）：key 由页面绑定「意图签名」（同反馈重试复用、变更换新）。 */
  fineTune(courseId: string, feedback: string, expectedDraftRevision: number, idempotencyKey: string): Promise<SyllabusCourseOverviewDTO>;
  activate(courseId: string, body: { expectedCurrentSyllabusRevisionId: string | null; expectedDraftRevision: number; runtimeMode?: RuntimeMode }, idempotencyKey: string): Promise<ActivateSyllabusResult>;
  listAiCourses(): Promise<AiCourseSummaryRow[]>;
}

export function createSyllabusClient(): SyllabusClient {
  const esc = encodeURIComponent;
  return {
    generate: (userBrief, key) =>
      request(`/api/authoring/syllabus/generate`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ userBrief }) }),
    generateContract: (seed, key) =>
      request(`/api/authoring/contract/generate`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ seed }) }),
    getContract: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/contract`),
    reviseContract: (courseId, feedback, expectedDraftRevision, key) =>
      request(`/api/authoring/courses/${esc(courseId)}/contract`, { method: "PUT", headers: idempotencyHeaders(key), body: JSON.stringify({ feedback, expectedDraftRevision }) }),
    approveContract: (courseId, expectedDraftRevision, key) =>
      request(`/api/authoring/courses/${esc(courseId)}/contract/approve`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ expectedDraftRevision }) }),
    generateOutlineFromContract: (courseId, contractRevisionId, key) =>
      request(`/api/authoring/courses/${esc(courseId)}/syllabus/generate`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ contractRevisionId }) }),
    getOverview: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/syllabus`),
    fineTune: (courseId, feedback, expectedDraftRevision, key) =>
      request(`/api/authoring/courses/${esc(courseId)}/syllabus`, { method: "PUT", headers: idempotencyHeaders(key), body: JSON.stringify({ feedback, expectedDraftRevision }) }),
    activate: (courseId, body, key) =>
      request(`/api/authoring/courses/${esc(courseId)}/syllabus/activate`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify(body) }),
    listAiCourses: async () => (await request<{ courses: AiCourseSummaryRow[] }>(`/api/authoring/syllabus/courses`)).courses
  };
}
