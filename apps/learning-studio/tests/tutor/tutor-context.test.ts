import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TutorContextResolver } from "../../src/modules/tutor/tutor-context.js";
import { LearningService } from "../../src/modules/learning/learning-service.js";
import { completionHarness } from "../adaptive/adaptive-completion-fixtures.js";

describe("tutor context from frozen learning sources", () => {
  it("uses exact adaptive activity questions and rejects wrong sources and future activities", async () => {
    const h = await completionHarness();
    const initial = (await h.store.readSession(h.run.sessionId))!;
    await h.store.saveSession({ ...initial, activityProgress: initial.activityProgress.map(entry => ({ ...entry, state: "not-started" })) });
    const legacy = new LearningService({ syllabus: h.syllabus, versions: h.versions, learning: h.learning, lock: h.lock });
    const resolver = new TutorContextResolver(legacy, h.learningService);
    const context = await resolver.resolve(h.run.sessionId, "a0", h.snapshots[0]!.activitySnapshotId);
    expect(context.questions).toEqual([{ type: "short-answer", prompt: "What is the balance?" }]);
    expect(JSON.stringify(context)).not.toMatch(/accepted|121|feedback|evidenceId|key|requestHash/);
    await expect(resolver.resolve(h.run.sessionId, "a0", h.snapshots[1]!.activitySnapshotId)).rejects.toMatchObject({ code: "CONTENT_SOURCE_MISMATCH" });
    await expect(resolver.resolve(h.run.sessionId, "a1", h.snapshots[1]!.activitySnapshotId)).rejects.toMatchObject({ code: "VERSION_LOCKED" });
    expect(await h.store.readSession(h.run.sessionId)).toEqual({ ...initial, activityProgress: initial.activityProgress.map(entry => ({ ...entry, state: "not-started" })) });
  });

  it("also resolves an existing version snapshot without exposing its session secrets", async () => {
    const h = await completionHarness();
    const manifest = await h.versions.writeSnapshotPackage({ courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId, blueprintId: "v1",
      content: { activities: [h.snapshots[0]!.activity] }, questions: { questions: h.snapshots[0]!.questions },
      attempt: { attemptNo: 1, eventId: "tutor", key: "tutor", requestHash: "hash" }, generatorStrategy: "test",
      validation: { status: "valid", gateVersion: "test", checkedAt: "2026-10-25T00:00:00.000Z" }, summaryForNextVersion: "summary", tempKey: "tutor", contractRevisionId: h.context.contractRevisionId });
    const sessionId = "sess-1111111111111111";
    await h.learning.saveSession({ sessionId, courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId, blueprintId: "v1", snapshotId: manifest.metadata.snapshotId,
      learnerId: "default", key: "private-key", requestHash: "private-hash", lastActivityId: "a0", activityProgress: [{ activityId: "a0", state: "in-progress" }],
      attempts: [], startedAt: "2026-10-25T00:00:00.000Z", endedAt: null });
    const legacy = new LearningService({ syllabus: h.syllabus, versions: h.versions, learning: h.learning, lock: h.lock });
    const context = await new TutorContextResolver(legacy).resolve(sessionId, "a0", manifest.metadata.snapshotId);
    expect(context.activity.title).toBe("Step 0");
    expect(JSON.stringify(context)).not.toMatch(/accepted|private-key|private-hash|feedback/);
    const file = join(h.versions.versionsRoot, h.run.courseId, h.run.syllabusRevisionId, "v1", manifest.metadata.snapshotId, "content.json");
    const stored = JSON.parse(await readFile(file, "utf8")); stored.activities[0].title = "篡改后的标题";
    await writeFile(file, JSON.stringify(stored));
    await expect(new TutorContextResolver(legacy).resolve(sessionId, "a0", manifest.metadata.snapshotId)).rejects.toMatchObject({ code: "RECOVERY_REQUIRED" });
  });

  it("does not confuse identically named questions in different adaptive activity snapshots", async () => {
    const h = await completionHarness();
    const second = structuredClone(h.snapshots[1]!);
    second.activitySnapshotId = "act-snap-9999999999999999";
    second.questions[0]!.id = "q0"; second.questions[0]!.prompt = "第二个活动自己的问题";
    second.activity.questionBindings[0]!.questionId = "q0";
    await h.store.writeActivityCandidate(second);
    const run = (await h.store.readRun(h.run.runId))!;
    await h.store.saveRun({ ...run, activityRefs: run.activityRefs.map(ref => ref.slotId === "a1" ? { ...ref, activitySnapshotId: second.activitySnapshotId } : ref) });
    const legacy = new LearningService({ syllabus: h.syllabus, versions: h.versions, learning: h.learning, lock: h.lock });
    const context = await new TutorContextResolver(legacy, h.learningService).resolve(h.run.sessionId, "a1", second.activitySnapshotId);
    expect(context.questions).toEqual([{ type: "short-answer", prompt: "第二个活动自己的问题" }]);
  });
});
