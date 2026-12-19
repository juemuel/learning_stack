import type { TutorRequest, TutorThreadDTO } from "../../shared/tutor-contracts.js";
import { ApiError } from "./authoring-client.js";

export interface TutorClient {
  get(sessionId: string, activityId: string, sourceId: string): Promise<TutorThreadDTO>;
  submit(sessionId: string, activityId: string, request: TutorRequest, key: string): Promise<TutorThreadDTO>;
}
const path = (sessionId: string, activityId: string) => `/api/learning/sessions/${encodeURIComponent(sessionId)}/activities/${encodeURIComponent(activityId)}/tutor`;
async function request(url: string, init?: RequestInit): Promise<TutorThreadDTO> {
  let response: Response;
  try { response = await fetch(url, { ...init, headers: { Accept: "application/json", ...init?.headers } }); }
  catch { throw new ApiError(0, null, "连接暂时中断，正在确认已保存的问答。"); }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, body?.code ?? null, body?.message ?? "助教请求失败，请重试。");
  if (!body || !Array.isArray(body.turns)) throw new ApiError(0, null, "问答响应不完整，请重新读取。");
  return body as TutorThreadDTO;
}
export function createTutorClient(): TutorClient {
  return { get: (sessionId, activityId, sourceId) => request(`${path(sessionId, activityId)}?sourceId=${encodeURIComponent(sourceId)}`),
    submit: (sessionId, activityId, input, key) => request(path(sessionId, activityId), { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key }, body: JSON.stringify(input) }) };
}
