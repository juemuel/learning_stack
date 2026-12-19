import type { JudgedResult } from "../../shared/question-judging.js";
import type { ReviewItem } from "./review-schema.js";

/**
 * 确定性间隔调度（spec §5；2026-09-15 裁定 §10.1）。常量集中在此，调参只改常量不改结构；
 * 全部时间由调用方注入（服务层传 now()，测试传固定 Date），无真实延迟依赖。
 */

/** 间隔阶梯（天）：passStreak 1→+1d、2→+3d、3→+7d、≥4→+14d（封顶，mastered 后仍按阶梯）。 */
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14] as const;
/** mastered 阈值 = 连续 3 次判对。 */
export const MASTERED_THRESHOLD = 3;
/** 判错重练间隔（天）。 */
const FAIL_INTERVAL_DAYS = 1;

export type ReviewSubmissionResult = "pass" | "gap-found";

/** judgeAnswer 四值 → 复习提交结果（spec §4.0 复习提交期表：correct→pass；incorrect→gap-found；self-checked→自评值；recalled→pass）。 */
export function toReviewResult(judged: JudgedResult, selfAssessment: "pass" | "gap-found" | null): ReviewSubmissionResult {
  switch (judged) {
    case "correct":
      return "pass";
    case "incorrect":
      return "gap-found";
    case "self-checked":
      return selfAssessment ?? "gap-found"; // 服务端采信自评；缺失时 fail-closed 记缺口
    case "recalled":
      return "pass";
  }
}

function plusDays(now: Date, days: number): string {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * 推进复习项状态（纯函数，spec §5）：
 * - 判对：passStreak += 1；status：passStreak ≥ 3 → mastered，否则 pending；
 *   nextReviewAt = 本次判题时刻 + 阶梯[passStreak]（≥4 封顶 +14d）。
 * - 判错：passStreak = 0；status = needs-review；nextReviewAt = +1 天。
 */
export function applyReviewResult(item: ReviewItem, result: ReviewSubmissionResult, now: Date): ReviewItem {
  const nowIso = now.toISOString();
  if (result === "pass") {
    const passStreak = item.passStreak + 1;
    const interval = REVIEW_INTERVAL_DAYS[Math.min(passStreak, REVIEW_INTERVAL_DAYS.length) - 1];
    return {
      ...item,
      passStreak,
      status: passStreak >= MASTERED_THRESHOLD ? "mastered" : "pending",
      lastResult: "pass",
      nextReviewAt: plusDays(now, interval),
      updatedAt: nowIso
    };
  }
  return {
    ...item,
    passStreak: 0,
    status: "needs-review",
    lastResult: "gap-found",
    nextReviewAt: plusDays(now, FAIL_INTERVAL_DAYS),
    updatedAt: nowIso
  };
}
