import { randomUUID } from "node:crypto";

/** 不透明 sessionId：`sess-` + 16 位 hex（与 S-A id 属性同款：不透明/不可变/路径安全）。 */
export function newSessionId(): string {
  return `sess-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

/** 服务端生成的 attempt 记录 id。 */
export function newAttemptId(): string {
  return `att-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}
