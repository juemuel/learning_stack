import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { reviewItemSchema, reviewSessionSchema, normalizeReviewSource } from "../../src/modules/review/review-schema.js";
import { ReviewService } from "../../src/modules/review/review-service.js";
import { ReviewSourceResolver } from "../../src/modules/review/source-resolver.js";
import { recoverReviewMarkers } from "../../src/modules/review/rebuild.js";
import { completionHarness } from "../adaptive/adaptive-completion-fixtures.js";

it("legacy source normalizes in memory without queue or session read rewriting bytes", async () => {
  const h = await completionHarness();
  const now = "2026-10-08T00:00:00.000Z";
  const item = { itemId: "review-itm-" + "a".repeat(16), courseId: h.run.courseId, questionId: "q0", sourceSnapshotId: "snap-" + "b".repeat(16), sourceBlueprintId: "v1", sourceActivityId: "a0", originBindingId: null, knowledgePointIds: [], origin: "reviewable", status: "pending", passStreak: 0, lastResult: null, nextReviewAt: now, createdAt: now, updatedAt: now };
  await h.review.saveItem(reviewItemSchema.parse(item));
  const itemPath = join(h.review.reviewRoot, item.courseId, "items", item.itemId + ".json");
  await writeFile(itemPath, JSON.stringify(item));
  const session = { reviewSessionId: "review-ses-" + "c".repeat(16), courseId: item.courseId, items: [{ itemId: item.itemId, questionId: "q0", sourceSnapshotId: item.sourceSnapshotId, answered: false, result: null }], mode: "review", key: "legacy", requestHash: "hash", startedAt: now, endedAt: null };
  await h.review.saveSession(reviewSessionSchema.parse(session));
  const sessionPath = join(h.review.reviewRoot, item.courseId, "sessions", session.reviewSessionId + ".json");
  await writeFile(sessionPath, JSON.stringify(session));
  expect((await h.review.listItems(item.courseId))[0]!.source).toEqual({ kind: "version-snapshot", snapshotId: item.sourceSnapshotId });
  expect((await h.review.findSessionById(session.reviewSessionId))!.items[0]!.source).toEqual({ kind: "version-snapshot", snapshotId: item.sourceSnapshotId });
  expect(await readFile(itemPath, "utf8")).toBe(JSON.stringify(item));
  expect(await readFile(sessionPath, "utf8")).toBe(JSON.stringify(session));
});
it("mixed_sources_queue_session_attempt_marker routes adaptive review and keeps missing archive marker", async () => {
  const h = await completionHarness();
  await h.learningService.completeVersion(h.run.sessionId, "complete");
  const review = new ReviewService({ review: h.review, versions: h.versions, resolver: new ReviewSourceResolver({ versions: h.versions, adaptive: h.store }), lock: h.lock, now: () => new Date("2099-01-01T00:00:00Z") });
  const queue = await review.queue(h.run.courseId);
  expect(queue).toHaveLength(2);
  expect(queue[0]!.source.kind).toBe("activity-snapshot");
  expect(JSON.stringify(queue)).not.toContain("accepted");
  const started = await review.startOrResumeSession(h.run.courseId, "review", "review");
  expect((await review.getSessionView(started.session.reviewSessionId)).questions).toHaveLength(2);
  for (const item of started.session.items) expect(await review.submitAttempt(started.session.reviewSessionId, item.itemId, "121", null)).toMatchObject({ result: "pass" });
  const dir = join(h.review.reviewRoot, "rebuild", h.run.courseId);
  await mkdir(dir, { recursive: true });
  const marker = { kind: "activity-run", courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId, blueprintId: h.run.blueprintId, runId: h.run.runId, archiveId: "archive-" + "9".repeat(16), requestedAt: "2026-10-08T00:00:00.000Z" };
  const path = join(dir, h.run.runId + ".json");
  await writeFile(path, JSON.stringify(marker));
  const warnings: string[] = [];
  await recoverReviewMarkers({ review: h.review, versions: h.versions, adaptive: h.store, learning: h.learning, now: () => new Date(), warn: message => warnings.push(message) }, (courseId, action) => h.lock.withLock(courseId, action));
  expect(await h.review.listMarkers()).toHaveLength(1);
  expect(await readFile(path, "utf8")).toBe(JSON.stringify(marker));
  expect(warnings).toHaveLength(1);
});

it("different runs with the same questionId stay separate through queue, session and adjudication", async () => {
  const h = await completionHarness();
  await h.learningService.completeVersion(h.run.sessionId, "complete");
  const other = (await h.store.listRuns()).find(run => run.blueprintId === "v2")!;
  const identity = { ...h.context.identity, blueprintId: "v2" };
  const snapshot = { ...h.snapshots[0]!, identity, runId: other.runId, activitySnapshotId: "act-snap-" + "8".repeat(16),
    questions: [{ ...h.snapshots[0]!.questions[0]!, prompt: "Second run balance?", accepted: { values: ["144"], normalize: "trim" as const } }] };
  await h.store.writeActivityCandidate(snapshot);
  await h.store.saveRun({ ...other, state: "active", planId: snapshot.planId,
    activityRefs: [{ slotId: snapshot.slotId, activitySnapshotId: snapshot.activitySnapshotId, inputHash: snapshot.provenance.inputHash, jobId: snapshot.provenance.jobId }] });
  const source = { kind: "activity-snapshot" as const, runId: other.runId, activitySnapshotId: snapshot.activitySnapshotId };
  const oldItem = (await h.review.listItems(h.run.courseId)).find(item => item.questionId === "q0")!;
  await h.review.saveItem(reviewItemSchema.parse({ ...oldItem, itemId: "review-itm-" + "d".repeat(16), source, sourceBlueprintId: "v2" }));
  expect((await h.review.findItemByNaturalKey(h.run.courseId, source, "q0"))!.itemId).toBe("review-itm-" + "d".repeat(16));
  expect((await h.review.findItemByNaturalKey(h.run.courseId, normalizeReviewSource(oldItem), "q0"))!.itemId).toBe(oldItem.itemId);
  const review = new ReviewService({ review: h.review, versions: h.versions, resolver: new ReviewSourceResolver({ versions: h.versions, adaptive: h.store }), lock: h.lock, now: () => new Date("2099-01-01T00:00:00Z") });
  const started = await review.startOrResumeSession(h.run.courseId, "review", "collisions");
  const view = await review.getSessionView(started.session.reviewSessionId);
  expect(view.questionItems.filter(entry => entry.question.id === "q0").map(entry => entry.question.prompt).sort()).toEqual(["Second run balance?", "What is the balance?"]);
  expect(await review.submitAttempt(started.session.reviewSessionId, oldItem.itemId, "121", null)).toMatchObject({ result: "pass" });
  expect(await review.submitAttempt(started.session.reviewSessionId, "review-itm-" + "d".repeat(16), "121", null)).toMatchObject({ result: "gap-found" });
});

it("untouched legacy marker, queue and open session remain readable alongside adaptive items", async () => {
  const h = await completionHarness();
  const legacyRevision = "syl-" + "e".repeat(16);
  const manifest = await h.versions.writeSnapshotPackage({ courseId: h.run.courseId,
    syllabusRevisionId: legacyRevision, blueprintId: "legacy",
    content: { activities: [h.snapshots[0]!.activity] }, questions: { questions: h.snapshots[0]!.questions },
    attempt: { attemptNo: 1, eventId: "legacy", key: "legacy", requestHash: "legacy" },
    generatorStrategy: "explicit-fixture", validation: { status: "valid", gateVersion: "test", checkedAt: "2026-10-08T00:00:00.000Z" },
    summaryForNextVersion: "Legacy", tempKey: "legacy", contractRevisionId: h.context.contractRevisionId });
  const now = "2026-10-08T00:00:00.000Z";
  const item = { itemId: "review-itm-" + "e".repeat(16), courseId: h.run.courseId, questionId: "q0", sourceSnapshotId: manifest.metadata.snapshotId, sourceBlueprintId: "legacy", sourceActivityId: "a0", originBindingId: "b0", knowledgePointIds: [], origin: "reviewable", status: "pending", passStreak: 0, lastResult: null, nextReviewAt: now, createdAt: now, updatedAt: now };
  await h.review.saveItem(reviewItemSchema.parse(item));
  const itemPath = join(h.review.reviewRoot, item.courseId, "items", item.itemId + ".json");
  await writeFile(itemPath, JSON.stringify(item));
  const session = { reviewSessionId: "review-ses-" + "e".repeat(16), courseId: item.courseId, items: [{ itemId: item.itemId, questionId: "q0", sourceSnapshotId: item.sourceSnapshotId, answered: false, result: null }], mode: "review", key: "legacy", requestHash: "hash", startedAt: now, endedAt: null };
  await h.review.saveSession(reviewSessionSchema.parse(session));
  const sessionPath = join(h.review.reviewRoot, item.courseId, "sessions", session.reviewSessionId + ".json");
  await writeFile(sessionPath, JSON.stringify(session));
  const marker = { courseId: h.run.courseId, snapshotId: item.sourceSnapshotId, syllabusRevisionId: legacyRevision, blueprintId: "legacy", requestedAt: now };
  await h.review.writeMarker(marker);
  const markerPath = join(h.review.reviewRoot, "rebuild", marker.courseId, marker.snapshotId + ".json");
  await writeFile(markerPath, JSON.stringify(marker));
  await h.learningService.completeVersion(h.run.sessionId, "complete");
  const resolver = new ReviewSourceResolver({ versions: h.versions, adaptive: h.store });
  const service = new ReviewService({ review: h.review, versions: h.versions, resolver, lock: h.lock, now: () => new Date("2099-01-01T00:00:00Z") });
  const queue = await service.queue(item.courseId);
  expect(queue).toHaveLength(3);
  expect((await resolver.resolve(item.courseId, normalizeReviewSource(item), "q0")).syllabusRevisionId).toBe(legacyRevision);
  expect((await service.getSessionView(session.reviewSessionId)).questions[0]!.prompt).toBe("What is the balance?");
  expect(await readFile(itemPath, "utf8")).toBe(JSON.stringify(item));
  expect(await readFile(sessionPath, "utf8")).toBe(JSON.stringify(session));
  expect(await readFile(markerPath, "utf8")).toBe(JSON.stringify(marker));
  const fresh = await service.startOrResumeSession(item.courseId, "review", "fresh-mixed");
  const legacyEntry = fresh.session.items.find(entry => entry.itemId === item.itemId)!;
  expect(legacyEntry.syllabusRevisionId).toBe(legacyRevision);
  expect(legacyEntry.sourceBlueprintId).toBe("legacy");
  expect(await service.submitAttempt(session.reviewSessionId, item.itemId, "121", null)).toMatchObject({ result: "pass", sessionEnded: true });
  const warnings: string[] = [];
  await recoverReviewMarkers({ review: h.review, versions: h.versions, adaptive: h.store, learning: h.learning, resolver, now: () => new Date(), warn: message => warnings.push(message) }, (courseId, action) => h.lock.withLock(courseId, action));
  expect(await readFile(markerPath, "utf8")).toBe(JSON.stringify(marker));
  expect(warnings[0]).toContain("no ended learning session");
});
