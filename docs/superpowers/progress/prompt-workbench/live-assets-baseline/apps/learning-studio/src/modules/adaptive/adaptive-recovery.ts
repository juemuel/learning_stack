import type { CourseLock } from "../authoring/course-lock.js";
import type { AdaptiveStore } from "./adaptive-store.js";
import type { AdaptiveLearningService } from "./adaptive-learning-service.js";
import type { AdaptiveGenerationService, RecoveryStats as GenerationRecoveryStats } from "./adaptive-generation-service.js";
import type { AttemptIntent, CompletionIntent } from "./adaptive-intent-store.js";

export interface RecoveryStats extends GenerationRecoveryStats {
  attemptsReplayed: number;
  completionsReplayed: number;
  intentFailures: number;
}
export interface AdaptiveRecoveryDeps {
  store: AdaptiveStore;
  learning: AdaptiveLearningService;
  generation: AdaptiveGenerationService;
  lock: CourseLock;
  recoverReview: () => Promise<void>;
  warn: (message: string) => void;
}
/** Facts settle globally before any provider job resumes. Locked primitives never acquire the lock. */
export async function recoverAdaptiveRuntime(deps: AdaptiveRecoveryDeps): Promise<RecoveryStats> {
  const stats: RecoveryStats = { reconciled: 0, resumed: 0, failed: 0, recoveryRequired: 0,
    attemptsReplayed: 0, completionsReplayed: 0, intentFailures: 0 };
  const attempts: AttemptIntent[] = [];
  const completions: CompletionIntent[] = [];
  const runs = await deps.store.listRuns();
  const blocked = new Set<string>();
  const fail = async (runId: string, courseId: string) => {
    blocked.add(runId);
    stats.intentFailures++;
    deps.warn(`Adaptive intent recovery requires attention for run ${runId}`);
    await deps.lock.withLock(courseId, async () => {
      const run = await deps.store.readRun(runId);
      if (run && run.state !== "completed") await deps.store.saveRun({ ...run, state: "recovery-required" });
    });
  };
  for (const run of runs) {
    try {
      const pending = await deps.lock.withLock(run.courseId, async () => {
        const intents = await deps.learning.intents.listPendingAttemptIntents(run.sessionId);
        for (const intent of intents) {
          await deps.learning.replayAttemptIntentLocked(intent);
          stats.attemptsReplayed++;
        }
        return intents;
      });
      attempts.push(...pending);
    } catch { await fail(run.runId, run.courseId); }
  }
  for (const run of runs) {
    if (blocked.has(run.runId)) continue;
    try {
      const pending = await deps.lock.withLock(run.courseId, async () => {
        const intents = await deps.learning.intents.listPendingCompletionIntents(run.sessionId);
        for (const intent of intents) {
          await deps.learning.replayCompletionIntentLocked(intent);
          stats.completionsReplayed++;
        }
        return intents;
      });
      completions.push(...pending);
    } catch { await fail(run.runId, run.courseId); }
  }
  Object.assign(stats, await deps.generation.startupRecovery());
  // Scheduling and provider execution own their lock boundaries and run after all fact replay.
  for (const intent of attempts) if (!blocked.has(intent.runId)) await deps.learning.scheduleCommittedIntent(intent);
  for (const intent of completions) if (!blocked.has(intent.runId)) await deps.learning.scheduleCompletedIntent(intent);
  await deps.recoverReview();
  return stats;
}
