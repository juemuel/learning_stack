import { describe, expect, it } from "vitest";
import { reviewItemSchema, type ReviewItem } from "../../src/modules/review/review-schema.js";
import { applyReviewResult, toReviewResult, MASTERED_THRESHOLD, REVIEW_INTERVAL_DAYS } from "../../src/modules/review/scheduler.js";

const T0 = new Date("2026-09-21T08:00:00Z");

function makeItem(overrides: Partial<ReviewItem> = {}): ReviewItem {
  const iso = T0.toISOString();
  return reviewItemSchema.parse({
    itemId: "review-itm-0000000000000001",
    courseId: "c-demo",
    questionId: "v1-q-1",
    sourceSnapshotId: "snap-0123456789abcdef",
    sourceBlueprintId: "v1",
    sourceActivityId: null,
    originBindingId: null,
    knowledgePointIds: [],
    origin: "wrong-answer",
    status: "pending",
    passStreak: 0,
    lastResult: null,
    nextReviewAt: iso,
    createdAt: iso,
    updatedAt: iso,
    ...overrides
  });
}

describe("toReviewResult（spec §4.0 复习提交期映射表）", () => {
  it("correct→pass；incorrect→gap-found；recalled→pass；self-checked→按自评值（缺省 fail-closed 为 gap-found）", () => {
    expect(toReviewResult("correct", null)).toBe("pass");
    expect(toReviewResult("incorrect", null)).toBe("gap-found");
    expect(toReviewResult("recalled", null)).toBe("pass");
    expect(toReviewResult("self-checked", "pass")).toBe("pass");
    expect(toReviewResult("self-checked", "gap-found")).toBe("gap-found");
    expect(toReviewResult("self-checked", null)).toBe("gap-found");
  });
});

describe("applyReviewResult（间隔阶梯 + 掌握状态机，spec §5；时钟注入）", () => {
  it("判对阶梯推进：streak 0→1→2→3 的间隔为 +1d/+3d/+7d；streak 3 → mastered", () => {
    const now = T0;
    let item = makeItem();
    item = applyReviewResult(item, "pass", now);
    expect(item).toMatchObject({ passStreak: 1, status: "pending", lastResult: "pass" });
    expect(item.nextReviewAt).toBe(new Date("2026-09-22T08:00:00Z").toISOString());

    item = applyReviewResult(item, "pass", now);
    expect(item.passStreak).toBe(2);
    expect(item.nextReviewAt).toBe(new Date("2026-09-24T08:00:00Z").toISOString());
    expect(item.status).toBe("pending");

    item = applyReviewResult(item, "pass", now);
    expect(item.passStreak).toBe(3);
    expect(item.status).toBe("mastered");
    expect(item.nextReviewAt).toBe(new Date("2026-09-28T08:00:00Z").toISOString());
  });

  it("阶梯封顶：streak ≥ 4 一律 +14 天，mastered 后继续按阶梯", () => {
    const now = T0;
    let item = makeItem({ passStreak: 3, status: "mastered" });
    item = applyReviewResult(item, "pass", now);
    expect(item).toMatchObject({ passStreak: 4, status: "mastered" });
    expect(item.nextReviewAt).toBe(new Date("2026-10-05T08:00:00Z").toISOString());

    item = applyReviewResult(item, "pass", now);
    expect(item.passStreak).toBe(5);
    expect(item.nextReviewAt).toBe(new Date("2026-10-05T08:00:00Z").toISOString());
  });

  it("判错 → needs-review + passStreak 清零 + nextReviewAt +1 天；mastered 回落", () => {
    const now = T0;
    const failed = applyReviewResult(makeItem({ passStreak: 2 }), "gap-found", now);
    expect(failed).toMatchObject({ passStreak: 0, status: "needs-review", lastResult: "gap-found" });
    expect(failed.nextReviewAt).toBe(new Date("2026-09-22T08:00:00Z").toISOString());

    const demoted = applyReviewResult(makeItem({ passStreak: 3, status: "mastered" }), "gap-found", now);
    expect(demoted).toMatchObject({ passStreak: 0, status: "needs-review" });
  });

  it("needs-review 判对一次 → 回到 pending（streak 1）；updatedAt 取注入时钟", () => {
    const later = new Date("2026-09-23T10:30:00Z");
    const item = applyReviewResult(makeItem({ status: "needs-review" }), "pass", later);
    expect(item).toMatchObject({ passStreak: 1, status: "pending", lastResult: "pass" });
    expect(item.updatedAt).toBe(later.toISOString());
  });

  it("常量已裁定：阶梯 1/3/7/14 封顶、mastered 阈值 3（裁定记录 §10.1）", () => {
    expect(REVIEW_INTERVAL_DAYS).toEqual([1, 3, 7, 14]);
    expect(MASTERED_THRESHOLD).toBe(3);
  });
});
