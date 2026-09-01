import type { LearningStatus } from "../shared/api-contracts.js";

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
