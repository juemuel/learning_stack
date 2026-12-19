# Task 3 report: adaptive learning, bounded evidence, and durable answer progression

Base: b1d049034c4e6ca2081474f5a42214c49e4e86d0.
Status: implemented and verified. Task 4 archive/version completion and Task 5 global startup coordinator/UI remain their own scopes.

## Result

- Actual server assembly now includes AdaptiveLearningService over the shared adaptive store, syllabus store, learning progress store, course lock and generation service.
- Frozen current revision chooses the start mode. Existing adaptive session identity chooses GET/attempt/activity-complete/continue mode. Legacy LearningSessionRecord and direct LearningService.startOrResumeSession/getLearningView/submitAttempt/completeActivity callers retain their original signatures.
- LearningService.startOrResumeForApi returns the new LearningStartResult root discriminator (`version-snapshot` or `adaptive-activity`). Adaptive start returns only sessionId/runId/runtimeMode, binds the pending/default identity even before a plan exists, rejects a completed blueprint, and initializes planned progress if the plan has already published.
- Pure adaptive GET derives planned progress from an empty persisted session without writing anything, returns actual published activities and sanitized questions plus activity source references and all planned slots, strips evidence/source fields from public attempt records, and reports run recovery state. Refresh does not schedule generation.
- Adaptive answer bodies are strict `{answer, activitySnapshotId}` and complete-activity bodies are strict `{activitySnapshotId}`. Both require Idempotency-Key. Strings max 4000, multiple-choice max 10 unique actual choice IDs, single-choice actual scalar IDs, self-check `pass`/`gap-found`, recall text; objects and unknown fields reject before durable writes.
- The exact published source is checked before adjudication, including actual run membership, slotId, provenance jobId and inputHash. Question/binding identity is resolved inside that immutable snapshot. Stale revisions, future sequential slots, closed/completing/recovery runs and completed activities reject new answers.
- Rule results, actual feedback, bounded answer, source identity, attempt/evidence IDs and timestamp are frozen in a durable attempt intent. Evidence -> embedded Attempt -> all planned progress -> committed intent phase are persisted in order under the course lock. Replays use those original facts and do not rejudge. Same key/full body returns the same outcome; changed body conflicts409; concurrency produces one attempt/evidence pair.
- Every wrong retry remains in actual evidence after a correct response; generation freezes the full committed session history. Self-check/recall do not prove mastery or complete reading. Explicit content-read completion uses an evidence-free intent and freezes unknown evidence if nothing was answered.
- Scheduling occurs after the course lock is released and after consistent answer facts commit. Allocation/provider failure preserves the answer/progress. Explicit continue replays pending intents, resumes missing boundaries and retries failed uncommitted jobs using frozen generation inputs; recovery-required rejects409.
- Adaptive version statuses expose runtimeMode/sessionId/runId, independent ready, plannedCount/readyCount/completedCount and generation status/job/error fields. hasSnapshot remains false for adaptive content; no VersionSnapshot is fabricated.
- The legacy whole-version GenerationService.resolveGeneration path now rejects adaptive current revisions409 RUNTIME_MODE_CONFLICT before provider checks/allocation. Thus the old POST generation entry cannot create a second whole-version content path for adaptive courses. Legacy generation regressions passed.

## Interfaces for Task 4

AdaptiveLearningService constructor deps: `{store, syllabus, learning, lock, generation, intents?, crashPoint?}`. Optional intents defaults to `new AdaptiveIntentStore(store)`. `crashPoint` has `intent | evidence | attempt | progress` durable boundaries.

Public methods:

- `startOrResume(courseId, blueprintId, key): Promise<AdaptiveStartResult>`.
- `ownsSession(sessionId): Promise<boolean>` and `isAdaptiveCourse(courseId): Promise<boolean>` for dispatch.
- `getLearningView(sessionId): Promise<AdaptiveLearningView>`; pure and safe.
- `submitAttempt(sessionId, bindingId, answer, key, activitySnapshotId): Promise<AttemptOutcome>`.
- `completeActivity(sessionId, activityId, key, activitySnapshotId): Promise<CompleteActivityResult>`.
- `continueRun(sessionId, key): Promise<JobSummary>`.
- `versionStatuses(courseId)` produces adaptive catalog statuses.
- `replayAttemptIntentLocked(intent): Promise<void>`: caller already holds the shared course lock; no lock acquisition or generation within this method. Already committed/scheduled facts are durable and need no replay.
- `scheduleCommittedIntent(intent): Promise<void>`: invoke outside the course lock; generation schedule and phase finalization use their own locks. Failure retains the committed intent for continuation.
- `replayPendingAttempts(): Promise<void>`: convenience coordinator that acquires each run's course lock to replay, then schedules outside it.

`AdaptiveLearningService.intents` is the server-only AdaptiveIntentStore instance. `requireSession`, source/current/sequential guards and rule/answer helpers are private; Task 4 can implement `completeVersion` in this same class with those guards as appropriate. Task 4 must add actual adaptive dispatch to the existing complete-version route, requiring its adaptive Idempotency-Key. That endpoint still retains its legacy implementation in this task; no fake completion is performed.

AdaptiveIntentStore is constructed with AdaptiveStore. All mutation methods require the caller's course lock; no method acquires a lock. Files live at each validated run's `intents/{attempt,completion}/<intentId>.json`. Writes use a unique temporary file plus bounded rename retry; schema and session/run identities are verified on reads/writes. Read failures are not converted to an empty journal.

Attempt intent shape is exported as AttemptIntent with `intentId, sessionId, runId, key, requestHash, source, operation, activityId, evidence, attempt, outcome, phase, createdAt`. `operation` is `attempt | content-read`; content-read holds null evidence/attempt and CompleteActivityResult, ordinary attempts hold EvidenceRecord/AdaptiveAttemptRecord and fixed rule AttemptOutcome. Both share the session-scoped mutation-key namespace. Attempt phases: `prepared | evidence | attempt | progress | committed | scheduled`.

Methods:

- `writeAttemptIntent(intent)`, `readAttemptByKey(sessionId,key)`.
- `listPendingAttemptIntents(sessionId?)` includes every phase except scheduled.
- `saveAttemptPhase(intent,phase)` persists and updates the passed intent's phase.
- Equivalent completion methods: `writeCompletionIntent(intent)`, `readCompletionByKey(sessionId,key)`, `listPendingCompletionIntents(sessionId?)`, `saveCompletionPhase(intent,phase)`.

CompletionIntent / completionIntentSchema are defined, without completion side effects, for Task 4:

```ts
{
  intentId: string; sessionId: string; runId: string;
  key: string; requestHash: string;
  archive: CompletionArchive; // archiveId, exact refs/attemptIds/coverage/endedAt frozen here
  nextBlueprintId: string | null;
  nextRunId: string | null;
  phase: CompletionPhase;
  createdAt: string;
}
```

Completion phases: `prepared | archive | session | run | progress | marker | review | next-run | committed | scheduled`. Task 4 owns archive/run/session/progress/review/bootstrap replay order and can set nextRunId once its pending run is allocated before saving its corresponding phase. Completion store serialization, compensation phase persistence, pending filtering, and same-key changed-fact conflicts have direct behavioral coverage.

## Interfaces for Task 5

- App assembly shares the same AdaptiveLearningService/AdaptiveGenerationService stores and lock, and injects adaptive learning into LearningService plus registerLearningRoutes.
- `replayPendingAttempts()` and the Locked/lock-free primitives above support the planned recovery ordering: replay answer intents first, then completion intents, then publication/job/bootstrap recovery. This task does not install a separate global recovery coordinator or move the existing generation-startup order; Task 5 owns that assembly change.
- HTTP `POST /api/learning/sessions/:sessionId/continue` requires Idempotency-Key; new/retried queued boundaries return202, existing status returns200. It returns safe JobSummary, never frozen inputs or Evidence.
- `LearningStartResult`, `adaptiveAttemptBodySchema` and `adaptiveCompleteActivityBodySchema` are exported from shared/api-contracts.ts. AdaptiveLearningView already includes activitySources for the client to submit exact content identity. The new scalar self-check/recall answer shape applies only to adaptive mode; legacy body behavior remains compatible.
- New error codes: INVALID_ANSWER400, CONTENT_SOURCE_MISMATCH409, RUNTIME_MODE_CONFLICT409. Existing RECOVERY_REQUIRED409, VERSION_LOCKED409, SESSION_CONFLICT409, SYLLABUS_CHANGED409 and IDEMPOTENCY_KEY_REUSED409 are reused.

## TDD and verification evidence

All commands below ran from `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio` with explicit authorized worktree escalation for writes/tests after the initial sandbox write was denied. No network calls, dependencies, real providers, or legacy data writes occurred.

1. `pnpm test -- tests/adaptive/adaptive-learning-routes.test.ts`
   - RED: 3 failed. Actual start/GET returned legacy404; whole-version trigger returned provider503 rather than frozen-mode409.
   - Initial GREEN iteration: start and generation guard passed; GET assertion initially assumed no startup job. Existing AdaptiveGenerationService.startupRecovery intentionally allocates missing bootstrap, so the read-only test was corrected to settle that already-created job and compare repeated GETs against the unchanged journal. GET itself does not schedule.
2. `pnpm test -- tests/adaptive/adaptive-learning.test.ts`
   - First fixture run errored because the binding lacked existing placement/order fields; fixed fixture before treating failures as RED.
   - RED: 12 failed / 2 passed. Missing submitAttempt behavior; safe planned view and completed-start guard already passed.
3. `pnpm test -- tests/adaptive/adaptive-attempt-recovery.test.ts`
   - RED: 7 failed. Durable attempt, recovery and concurrency methods absent.
4. `pnpm test -- tests/adaptive/adaptive-learning.test.ts tests/adaptive/adaptive-attempt-recovery.test.ts`
   - GREEN: 2 files / 21 tests passed.
5. `pnpm test -- tests/adaptive/adaptive-learning-routes.test.ts`
   - RED: 7 failed / 3 passed. Actual mutation routes returned404 instead of strict400/200; version statuses lacked adaptive readiness; continue route absent.
6. `pnpm test -- tests/adaptive/adaptive-learning.test.ts tests/adaptive/adaptive-attempt-recovery.test.ts tests/adaptive/adaptive-learning-routes.test.ts`
   - GREEN: 3 files / 31 tests passed; `pnpm typecheck` both configs passed.
7. `pnpm test -- tests/adaptive/adaptive-learning.test.ts tests/adaptive/adaptive-attempt-recovery.test.ts tests/adaptive/adaptive-learning-routes.test.ts tests/learning tests/generation/generation-routes.test.ts`
   - GREEN: 8 files / 79 tests passed with further boundary/recovery regression coverage.
8. `pnpm test -- tests/adaptive/adaptive-learning.test.ts -t 'starting after plan|corrupted run reference|safe GET reflects'`
   - RED: 3 failed / 24 skipped. Start left persisted progress empty, corrupt run provenance was accepted, run recovery state was invisible with no job.
9. The Step7 command again after those fixes:
   - GREEN: 8 files / 82 tests passed; both `pnpm typecheck` configs passed.
10. `pnpm test -- --maxWorkers=4`
    - Complete suite run exactly once: 88 files passed / 1 skipped; 665 tests passed / 5 skipped, zero failures; exit0; 19.36 seconds.
11. `pnpm typecheck`
    - Both main and server checks passed, exit0 after final complete suite.
12. `git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check`
    - Final whitespace check recorded before commit.

No unresolved test failure remains. Existing five skipped tests were preserved. Task 4 version completion/archive/review behavior and Task 5 complete startup coordinator/client changes are deliberately left to their assigned tasks.
