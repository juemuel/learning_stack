import type { LearningAttemptRecord } from "../../shared/learning-contracts.js";
import type { LearningEvidenceItem, LearningEvidenceSummary } from "../../shared/learning-evidence-contracts.js";
import { AuthoringError } from "../authoring/errors.js";

export interface EvidenceSource {
  sourceId: string;
  activity: { id: string; title: string; questionBindings: Array<{ bindingId: string; questionId: string }> };
  questions: Array<{ id: string; prompt: string }>;
}
export interface EvidenceAttempt extends LearningAttemptRecord { sourceId: string }

/** Sources have already passed their stored-content/identity checks. No answers are read. */
export function buildLearningEvidence(sources: EvidenceSource[], attempts: EvidenceAttempt[]): LearningEvidenceSummary {
  const fail = (): never => { throw new AuthoringError(409, "RECOVERY_REQUIRED"); };
  const key = (sourceId: string, activityId: string, bindingId: string) => JSON.stringify([sourceId, activityId, bindingId]);
  const definitions = new Map<string, { activityId: string; activityTitle: string; questionId: string; prompt: string }>();
  for (const source of sources) {
    const questions = new Map(source.questions.map(question => [question.id, question]));
    if (questions.size !== source.questions.length) fail();
    for (const binding of source.activity.questionBindings ?? []) {
      const question = questions.get(binding.questionId);
      if (!question) continue;
      const bindingKey = key(source.sourceId, source.activity.id, binding.bindingId);
      if (definitions.has(bindingKey)) fail();
      definitions.set(bindingKey, { activityId: source.activity.id, activityTitle: source.activity.title,
        questionId: question.id, prompt: question.prompt });
    }
  }
  const seen = new Map<string, string>();
  const byCheckpoint = new Map<string, EvidenceAttempt[]>();
  for (const attempt of attempts) {
    if (!attempt || typeof attempt !== "object" || typeof attempt.attemptId !== "string" || !attempt.attemptId
      || typeof attempt.sourceId !== "string" || typeof attempt.activityId !== "string"
      || typeof attempt.bindingId !== "string" || typeof attempt.questionId !== "string" || typeof attempt.submittedAt !== "string") fail();
    const checkpointKey = key(attempt.sourceId, attempt.activityId, attempt.bindingId);
    const definition = definitions.get(checkpointKey);
    if (!definition || definition.questionId !== attempt.questionId || !attempt.attemptId
      || !["correct", "incorrect", "self-checked", "recalled"].includes(attempt.result)
      || !Number.isFinite(Date.parse(attempt.submittedAt))) fail();
    const identity = JSON.stringify([checkpointKey, attempt.questionId, attempt.result, attempt.submittedAt]);
    const previous = seen.get(attempt.attemptId);
    if (previous !== undefined) {
      if (previous !== identity) fail();
      continue;
    }
    seen.set(attempt.attemptId, identity);
    const history = byCheckpoint.get(checkpointKey) ?? [];
    history.push(attempt);
    byCheckpoint.set(checkpointKey, history);
  }
  const items: LearningEvidenceItem[] = [];
  for (const [checkpointKey, definition] of definitions) {
    const history = byCheckpoint.get(checkpointKey);
    if (!history?.length) continue;
    history.sort((a, b) => Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
    const result = history[history.length - 1]!.result;
    items.push({ activityId: definition.activityId, activityTitle: definition.activityTitle, prompt: definition.prompt,
      attemptCount: history.length, result, corrected: result === "correct" && history.some(attempt => attempt.result === "incorrect") });
  }
  return {
    answeredCheckpoints: items.length,
    correctCheckpoints: items.filter(item => item.result === "correct").length,
    correctedCheckpoints: items.filter(item => item.corrected).length,
    needsPracticeCheckpoints: items.filter(item => item.result === "incorrect").length,
    selfAssessedCheckpoints: items.filter(item => item.result === "self-checked" || item.result === "recalled").length,
    items
  };
}
