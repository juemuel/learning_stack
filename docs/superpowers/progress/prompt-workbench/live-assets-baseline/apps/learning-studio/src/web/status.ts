import type { ImportWarning, LearningStatus } from "../shared/api-contracts.js";

/** Chinese display labels for canonical learning statuses. Status is always shown as text, never color alone. */
export const STATUS_LABELS: Record<LearningStatus, string> = {
  "not-started": "未开始",
  "in-progress": "学习中",
  reviewing: "待复习",
  "needs-review": "需复习",
  mastered: "已掌握"
};

export function statusLabel(status: LearningStatus): string {
  return STATUS_LABELS[status];
}

/**
 * Chinese labels for import warning codes. The learning workspace only ever shows
 * a count; full diagnostics (code, raw message, path) live in the authoring workspace.
 */
export const WARNING_LABELS: Record<ImportWarning["code"], string> = {
  MISSING_LEGACY_FILE: "缺少旧版页面",
  UNKNOWN_STATUS: "未知学习状态",
  INVALID_STATE_FILE: "课程状态文件无效"
};

export function warningLabel(code: ImportWarning["code"]): string {
  return WARNING_LABELS[code];
}
