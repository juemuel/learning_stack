import { describe, expect, it } from "vitest";
import { completionHarness } from "../adaptive/adaptive-completion-fixtures.js";
import { LearningService } from "../../src/modules/learning/learning-service.js";
import type { LearningSessionRecord } from "../../src/shared/learning-contracts.js";

describe("completed learning evidence from stored sources", () => {
  it("summarizes the real ended snapshot session without exposing answers or changing it", async () => {
    const h = await completionHarness();
    const manifest = await h.versions.writeSnapshotPackage({ courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId, blueprintId: "v1",
      content: { activities: [h.snapshots[0]!.activity] }, questions: { questions: h.snapshots[0]!.questions },
      attempt: { attemptNo: 1, eventId: "evidence", key: "evidence", requestHash: "hash" }, generatorStrategy: "test",
      validation: { status: "valid", gateVersion: "test", checkedAt: "2026-10-25T00:00:00.000Z" }, summaryForNextVersion: "已学内容", tempKey: "evidence", contractRevisionId: h.context.contractRevisionId });
    const endedAt = "2026-10-25T00:00:05.000Z";
    const session: LearningSessionRecord = { sessionId: "sess-1111111111111111", courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId,
      blueprintId: "v1", snapshotId: manifest.metadata.snapshotId, learnerId: "default", key: "private-key", requestHash: "private-hash", lastActivityId: "a0",
      activityProgress: [{ activityId: "a0", state: "completed" }], startedAt: "2026-10-25T00:00:00.000Z", endedAt,
      attempts: ["incorrect", "correct"].map((result, index) => ({ attemptId: `att-${index}`, activityId: "a0", bindingId: "b0", questionId: "q0",
        result: result as "incorrect" | "correct", submittedAt: `2026-10-25T00:00:0${index + 1}.000Z` })) };
    await h.learning.saveSession(session);
    await h.learning.saveProgress({ courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId, completedBlueprintIds: ["v1"], completedAt: { v1: endedAt }, updatedAt: endedAt });
    const service = new LearningService({ syllabus: h.syllabus, versions: h.versions, learning: h.learning, lock: h.lock });
    const details = await service.getCompletedVersionDetails(h.run.courseId, "v1");
    expect(details.learningEvidence).toMatchObject({ answeredCheckpoints: 1, correctCheckpoints: 1, correctedCheckpoints: 1,
      items: [{ prompt: "What is the balance?", attemptCount: 2 }] });
    const dto = JSON.stringify(details);
    for (const secret of ["accepted", "121", "private-key", "private-hash", "feedback"]) expect(dto).not.toContain(secret);
    expect(await h.learning.readSession(session.sessionId)).toEqual(session);
    for (const attempts of [{ damaged: true }, [null]]) {
      await h.learning.saveSession({ ...session, attempts } as unknown as LearningSessionRecord);
      await expect(service.getCompletedVersionDetails(h.run.courseId, "v1")).rejects.toMatchObject({ code: "RECOVERY_REQUIRED", status: 409 });
    }
    await h.learning.saveSession({ ...session, attempts: undefined } as unknown as LearningSessionRecord);
    expect((await service.getCompletedVersionDetails(h.run.courseId, "v1")).learningEvidence).toBeNull();
  });

  it("summarizes archived adaptive attempts against their exact published activity", async () => {
    const h = await completionHarness();
    const source = h.snapshots[0]!;
    const initial = (await h.store.readSession(h.run.sessionId))!;
    await h.store.saveSession({ ...initial, activityProgress: initial.activityProgress.map(entry => ({ ...entry, state: "in-progress" as const })) });
    await h.learningService.submitAttempt(h.run.sessionId, "b0", "100", "evidence-wrong", source.activitySnapshotId);
    await h.learningService.submitAttempt(h.run.sessionId, "b0", "121", "evidence-correct", source.activitySnapshotId);
    const answered = (await h.store.readSession(h.run.sessionId))!;
    await h.store.saveSession({ ...answered, activityProgress: answered.activityProgress.map(entry => ({ ...entry, state: "completed" as const })) });
    await h.learningService.completeVersion(h.run.sessionId, "evidence-complete");
    const content = await h.learningService.getCompletedContent(h.context.identity, null);
    expect(content?.learningEvidence).toMatchObject({ answeredCheckpoints: 1, correctCheckpoints: 1, correctedCheckpoints: 1,
      items: [{ prompt: "What is the balance?", attemptCount: 2 }] });
    expect(JSON.stringify(content)).not.toContain("evidenceId");
    expect(JSON.stringify(content)).not.toContain("accepted");
  });
});
