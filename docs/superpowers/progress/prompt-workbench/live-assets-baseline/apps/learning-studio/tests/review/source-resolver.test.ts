import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ReviewSourceResolver } from "../../src/modules/review/source-resolver.js";
import { completionHarness } from "../adaptive/adaptive-completion-fixtures.js";

it("activity source resolves actual historical revision and rejects foreign run membership", async () => {
  const h = await completionHarness();
  const resolver = new ReviewSourceResolver({ versions: h.versions, adaptive: h.store });
  const source = { kind: "activity-snapshot" as const, runId: h.run.runId, activitySnapshotId: h.snapshots[0]!.activitySnapshotId };
  const pointer = await h.syllabus.readCurrentPointer(h.run.courseId);
  await h.syllabus.writeCurrentPointer(h.run.courseId, { ...pointer, syllabusRevisionId: "syl-replaced" });
  expect(await resolver.resolve(h.run.courseId, source, "q0")).toMatchObject({ syllabusRevisionId: h.run.syllabusRevisionId, blueprintId: h.run.blueprintId, activityId: "a0" });
  const other = await h.store.ensurePending({ ...h.context.identity, blueprintId: "v2" });
  await expect(resolver.resolve(h.run.courseId, { ...source, runId: other.run.runId }, "q0")).rejects.toMatchObject({ code: "REVIEW_ITEM_NOT_FOUND" });
  await expect(resolver.resolve("other-course", source, "q0")).rejects.toMatchObject({ code: "REVIEW_ITEM_NOT_FOUND" });
});

it("legacy source integrity mismatch fails closed rather than judging changed payload", async () => {
  const h = await completionHarness();
  const manifest = await h.versions.writeSnapshotPackage({ courseId: h.run.courseId,
    syllabusRevisionId: h.run.syllabusRevisionId, blueprintId: "legacy",
    content: { activities: [h.snapshots[0]!.activity] }, questions: { questions: h.snapshots[0]!.questions },
    attempt: { attemptNo: 1, eventId: "legacy", key: "legacy", requestHash: "legacy" }, generatorStrategy: "explicit-fixture",
    validation: { status: "valid", gateVersion: "test", checkedAt: "2026-10-08T00:00:00.000Z" },
    summaryForNextVersion: "Legacy", tempKey: "legacy", contractRevisionId: h.context.contractRevisionId });
  const changed = { questions: [{ ...h.snapshots[0]!.questions[0]!, accepted: { values: ["changed"], normalize: "trim" } }] };
  await writeFile(join(h.versions.versionsRoot, h.run.courseId, h.run.syllabusRevisionId, "legacy", manifest.metadata.snapshotId, "questions.json"), JSON.stringify(changed));
  const resolver = new ReviewSourceResolver({ versions: h.versions, adaptive: h.store });
  await expect(resolver.resolve(h.run.courseId, { kind: "version-snapshot", snapshotId: manifest.metadata.snapshotId }, "q0")).rejects.toMatchObject({ code: "REVIEW_ITEM_NOT_FOUND" });
});
