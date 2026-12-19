import { describe, expect, it } from "vitest";
import { buildLearningEvidence, type EvidenceAttempt, type EvidenceSource } from "../../src/modules/learning/learning-evidence.js";
import { AuthoringError } from "../../src/modules/authoring/errors.js";

const sources: EvidenceSource[] = [{ sourceId: "snap-1", activity: { id: "a1", title: "时间轴练习", questionBindings: [
  { bindingId: "b1", questionId: "q1" }, { bindingId: "b2", questionId: "q2" }, { bindingId: "b3", questionId: "q3" }
] }, questions: [{ id: "q1", prompt: "现金流发生在何时？" }, { id: "q2", prompt: "计算终值" }, { id: "q3", prompt: "回忆关键步骤" }] }];
const attempt = (id: number, bindingId: string, questionId: string, result: EvidenceAttempt["result"], sourceId = "snap-1"): EvidenceAttempt => ({
  attemptId: `att-${id}`, sourceId, activityId: "a1", bindingId, questionId, result, submittedAt: `2026-10-25T00:00:0${id}.000Z`
});

describe("learning evidence", () => {
  it("counts checkpoints rather than attempts and keeps correction, incorrect and self-assessment distinct", () => {
    const evidence = buildLearningEvidence(sources, [attempt(1, "b1", "q1", "incorrect"), attempt(2, "b1", "q1", "correct"),
      attempt(3, "b2", "q2", "incorrect"), attempt(4, "b2", "q2", "incorrect"), attempt(5, "b3", "q3", "recalled")]);
    expect(evidence).toMatchObject({ answeredCheckpoints: 3, correctCheckpoints: 1, correctedCheckpoints: 1, needsPracticeCheckpoints: 1, selfAssessedCheckpoints: 1 });
    expect(evidence.items[0]).toEqual({ activityId: "a1", activityTitle: "时间轴练习", prompt: "现金流发生在何时？", attemptCount: 2, result: "correct", corrected: true });
  });

  it("deduplicates the same recorded event but distinguishes the same question across immutable sources", () => {
    const first = attempt(1, "b1", "q1", "correct");
    const evidence = buildLearningEvidence([...sources, { ...sources[0]!, sourceId: "snap-2" }], [first, first, attempt(2, "b1", "q1", "incorrect", "snap-2")]);
    expect(evidence).toMatchObject({ answeredCheckpoints: 2, correctCheckpoints: 1, needsPracticeCheckpoints: 1 });
    expect(evidence.items.map(item => item.attemptCount)).toEqual([1, 1]);
  });

  it("uses actual event time for the final result and never spreads private attempt fields", () => {
    const privateAttempt = { ...attempt(2, "b1", "q1", "correct"), answer: "private answer", evidenceId: "private evidence", feedback: "private feedback" };
    const evidence = buildLearningEvidence(sources, [privateAttempt, attempt(1, "b1", "q1", "incorrect")]);
    expect(evidence.items[0]).toMatchObject({ result: "correct", corrected: true });
    expect(JSON.stringify(evidence)).not.toContain("private");
  });

  it.each([
    { ...attempt(1, "b1", "q1", "correct"), questionId: "foreign-question" },
    { ...attempt(1, "b1", "q1", "correct"), sourceId: "foreign-snapshot" },
    { ...attempt(1, "b1", "q1", "correct"), activityId: "foreign-activity" }
  ])("rejects a result without its exact source and binding", bad => {
    expect(() => buildLearningEvidence(sources, [bad])).toThrowError();
  });

  it("rejects contradictory duplicate events and keeps empty history explicitly empty", () => {
    expect(() => buildLearningEvidence(sources, [attempt(1, "b1", "q1", "correct"), attempt(1, "b1", "q1", "incorrect")])).toThrowError();
    expect(buildLearningEvidence(sources, [])).toEqual({ answeredCheckpoints: 0, correctCheckpoints: 0, correctedCheckpoints: 0, needsPracticeCheckpoints: 0, selfAssessedCheckpoints: 0, items: [] });
  });

  it.each([null, {}, { ...attempt(1, "b1", "q1", "correct"), attemptId: 123 }])("controls malformed stored event rows", bad => {
    expect(() => buildLearningEvidence(sources, [bad as EvidenceAttempt])).toThrowError(AuthoringError);
  });
});
