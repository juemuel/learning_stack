import { AIGatewayError, type AIGatewayFailureReason } from '../ai/ai-gateway.js';

export interface AdaptiveFailureDiagnostic {
  reason: AIGatewayFailureReason | 'GENERATION_FAILED';
  elapsedMs: number;
  networkCode?: string;
  httpStatus?: number;
  timeoutMs?: number;
}
const REASONS = new Set<AIGatewayFailureReason>(['UNCONFIGURED', 'BLOCKED_ENDPOINT', 'REQUEST_FAILED', 'INVALID_RESPONSE']);
const NETWORK_CODES = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'EACCES', 'EPERM']);
/** Only gateway-owned fixed patterns and allowlisted codes survive. Never persist arbitrary error text. */
export function safeAdaptiveFailure(error: unknown, elapsedMs: number): AdaptiveFailureDiagnostic {
  const diagnostic: AdaptiveFailureDiagnostic = { reason: error instanceof AIGatewayError && REASONS.has(error.reason) ? error.reason : 'GENERATION_FAILED', elapsedMs: Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs)) : 0 };
  if (!(error instanceof AIGatewayError)) return diagnostic;
  const http = /^(?:AI 服务返回 HTTP (\d{3})|AI endpoint 返回重定向（HTTP (\d{3})），已拒绝跟随)$/.exec(error.message);
  if (http) {
    const status = Number(http[1] ?? http[2]);
    if (status >= 100 && status <= 599) diagnostic.httpStatus = status;
  }
  const cause = error.cause;
  if (cause && typeof cause === 'object') {
    const code = (cause as { code?: unknown }).code;
    if (typeof code === 'string' && NETWORK_CODES.has(code)) diagnostic.networkCode = code;
  }
  const timeoutSource = cause instanceof Error ? cause.message : error.message;
  const timeout = /^AI 请求超时（(\d{1,10})ms）$/.exec(timeoutSource);
  if (timeout) diagnostic.timeoutMs = Number(timeout[1]);
  return diagnostic;
}
