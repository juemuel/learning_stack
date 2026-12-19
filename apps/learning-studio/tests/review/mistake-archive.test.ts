import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { completionHarness } from "../adaptive/adaptive-completion-fixtures.js";
import { ReviewService } from "../../src/modules/review/review-service.js";
import { ReviewSourceResolver } from "../../src/modules/review/source-resolver.js";
import { newReviewItemId, newReviewSessionId, type ReviewItem } from "../../src/modules/review/review-schema.js";
import { readFile } from "node:fs/promises";

async function fixture() {
  const h = await completionHarness();
  const item: ReviewItem = {
    itemId: newReviewItemId(), courseId: h.run.courseId, questionId: "q0",
    source: { kind: "activity-snapshot", runId: h.run.runId, activitySnapshotId: h.snapshots[0]!.activitySnapshotId },
    syllabusRevisionId: h.run.syllabusRevisionId, sourceBlueprintId: "v1", sourceActivityId: "a0",
    originBindingId: "b0", knowledgePointIds: [], origin: "wrong-answer", status: "needs-review", passStreak: 0,
    lastResult: "gap-found", nextReviewAt: "2026-10-26T00:00:00.000Z", createdAt: "2026-10-20T00:00:00.000Z", updatedAt: "2026-10-25T00:00:00.000Z"
  };
  await h.review.saveItem(item);
  const service = new ReviewService({ review: h.review, versions: h.versions, lock: h.lock,
    resolver: new ReviewSourceResolver({ versions: h.versions, adaptive: h.store }), now: () => new Date("2026-10-25T00:00:00.000Z") });
  return { ...h, item, service };
}

describe("mistake archive", () => {
  it("returns historical questions with actual review results, excludes reviewable items and never exposes grading or private session fields", async () => {
    const h = await fixture();
    await h.review.saveItem({ ...h.item, itemId: newReviewItemId(), questionId: "q1", origin: "reviewable" });
    for (const [date, result] of [["2026-10-23", "pass"], ["2026-10-24", "gap-found"]] as const) {
      await h.review.saveSession({ reviewSessionId: newReviewSessionId(), courseId: h.run.courseId,
        items: [{ itemId: h.item.itemId, questionId: "q0", source: h.item.source, syllabusRevisionId: h.run.syllabusRevisionId,
          answered: true, result }], mode: "wrong-answer", key: "private-key", requestHash: "private-hash",
        startedAt: date + "T00:00:00.000Z", endedAt: null });
    }
    const result = await h.service.mistakes(h.run.courseId);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ question: { prompt: "What is the balance?" },
      history: [{ sessionStartedAt: "2026-10-23T00:00:00.000Z", result: "pass" },
        { sessionStartedAt: "2026-10-24T00:00:00.000Z", result: "gap-found" }] });
    const json = JSON.stringify(result);
    for (const secret of ["accepted", "121", "feedback", "private-key", "private-hash", "evidenceId"]) expect(json).not.toContain(secret);
  });

  it("retains mastered mistakes and unreadable sources without changing stored records", async () => {
    const h = await fixture();
    const mastered = { ...h.item, status: "mastered" as const, passStreak: 3 };
    await h.review.saveItem(mastered);
    const missing = { ...h.item, itemId: newReviewItemId(), questionId: "missing" };
    await h.review.saveItem(missing);
    const file = join(h.review.reviewRoot, h.run.courseId, "items", h.item.itemId + ".json");
    const before = await readFile(file, "utf8");
    // Historical source is immutable even if a recovery/import changes the current pointer.
    const pointer = await h.syllabus.readCurrentPointer(h.run.courseId);
    await h.syllabus.writeCurrentPointer(h.run.courseId, { ...pointer, syllabusRevisionId: "syl-replaced" });
    const result = await h.service.mistakes(h.run.courseId);
    expect(result.entries.find(entry => entry.itemId === h.item.itemId)).toMatchObject({ status: "mastered", passStreak: 3,
      question: { prompt: "What is the balance?" } });
    expect(result.entries.find(entry => entry.itemId === missing.itemId)).toMatchObject({ question: null });
    expect(await readFile(file, "utf8")).toBe(before);
  });
});
