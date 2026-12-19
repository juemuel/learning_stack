import { randomUUID } from "node:crypto";

/** 不透明 snapshotId：`snap-` + 16 位 hex（spec §4.5 属性：不透明/不可变/路径安全；唯一内容读取键 §7.1）。 */
export function newSnapshotId(): string {
  return `snap-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}
