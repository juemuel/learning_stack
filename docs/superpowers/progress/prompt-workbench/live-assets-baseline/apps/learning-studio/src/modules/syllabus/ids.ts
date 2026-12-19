import { createHash, randomUUID } from "node:crypto";

/** 由 Idempotency-Key 确定性派生 courseId（同 key 重放返回同一课程；slug 字符集）。 */
export function courseIdFromKey(key: string): string {
  return `c${createHash("sha256").update(`syllabus-course:${key}`).digest("hex").slice(0, 16)}`;
}

/** 无 key 时的随机 courseId（`c` + 16 位 hex，slug 字符集，路径安全）。 */
export function newCourseId(): string {
  return `c${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

/** 不透明 syllabusRevisionId：`syl-` + 16 位 hex（spec §4.5 属性：不透明/不可变/路径安全）。 */
export function newSyllabusRevisionId(): string {
  return `syl-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

/** 不透明 contractRevisionId：`ctr-` + 16 位 hex（spec 2026-09-21 §13.3，同样路径安全）。 */
export function newContractRevisionId(): string {
  return `ctr-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}
