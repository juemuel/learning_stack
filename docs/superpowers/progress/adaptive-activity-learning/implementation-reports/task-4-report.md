# Task 4 report: adaptive completion archives and mixed review sources

Base: f2ef319d4a8044869e110afb34f9021073a50530.
Status: implemented, self-reviewed and verified. Task 5 owns unified startup ordering and the client/UI consumption of the new DTOs.

## Changes

- The actual complete-version route dispatches adaptive sessions to `AdaptiveLearningService.completeVersion(sessionId, key)`, requiring Idempotency-Key only in adaptive mode. Legacy route behavior remains compatible.
- Completion checks every frozen plan slot and actual published source, slot goal coverage, global required teaching sections distributed across activities, and cumulative whole-version declared load counts. An incomplete version produces no completion intent or archive.
- A completion intent freezes the one archive identity, actual activity refs, actual attempt IDs, covered goals, endedAt and earliest remaining blueprint. Intent persistence closes the new-answer boundary even if run state has not yet persisted.
- Replay writes the immutable archive under adaptive storage, ends the session, completes the run and updates progress with fixed endedAt. A completed run remains completed through later compensation failures. Archived attempt lists retain every actual wrong/correct retry; reading creates no mastery attempts.
- Review effects and next pending allocation compensate independently after durable mainline completion. Partial review writes preserve the marker, archive, progress and next pending identity. Next bootstrap allocation runs outside the course lock; provider/allocation failure cannot undo completion. No archive is written to versions/.
- All review content reads now pass through ReviewSourceResolver, including queue, copied new session sources, session views, adjudication, legacy item derivation and adaptive archive rebuild. The resolver uses immutable historical identities, verifies run membership/provenance and legacy package identity/SHA/reference consistency, and never reads current syllabus content as a substitute.
- Old `{sourceSnapshotId}` items and session entries normalize to the source union in memory; reads do not rewrite old files. New session entries resolve and freeze their actual historical revision and tags even when selected from an old item. Natural keys include source kind, runId where applicable, immutable content ID and questionId; version-source records without optional sourceSnapshotId also deduplicate correctly.
- Mixed rebuild scanning recognizes existing `snap-16hex.json` markers and new `run-16hex.json` markers (the latter filename is the runId). Adaptive markers bind completed run and archive; missing/corrupt sources or archives remain on disk. Recovery derivation uses only archived refs and archived actual attempts.
- Existing interval scheduling is unchanged. Public review output sanitizes questions and includes no Evidence, answer payload, diagnostics or filesystem paths. Source collisions across runs are presented through itemId-bound questionItems.

## Task 5 exact interfaces

AdaptiveLearningService deps now optionally accept `{review: ReviewStore, resolver: ReviewSourceResolver}`; app assembly supplies the shared instances. Existing deps remain compatible.

Public completion/recovery methods:

```ts
completeVersion(sessionId: string, key: string): Promise<CompleteVersionResult>
replayCompletionIntentLocked(intent: CompletionIntent): Promise<void>
scheduleCompletedIntent(intent: CompletionIntent): Promise<void>
replayPendingCompletions(): Promise<void>
```

- `replayCompletionIntentLocked` assumes the caller holds the shared course lock; it never reacquires that lock or calls generation. It replays frozen core facts and compensates review and next pending identity allocation.
- `scheduleCompletedIntent` must run outside the course lock. It calls `generation.scheduleBootstrap(nextRunId)`, then finalizes the completion intent under its own course lock after review effects are complete. Failure leaves the intent pending.
- `replayPendingCompletions` is a convenience coordinator: per run it obtains the course lock for pending intent replay, releases the lock and schedules. A core recovery error is surfaced to its caller. For startup ordering that requires every completion fact to settle before generation recovery, Task 5 can list pending completion intents and call the locked primitive per course, then invoke the lock-free primitive after job recovery. Catch/report per-run failures in the unified coordinator if one broken run must not stop unrelated recovery.
- `continueRun(sessionId,key)` now detects pending completion intents before enforcing open-session guards, repairs them and returns the safe next run JobSummary (or `{status:"succeeded"}` when no next blueprint exists). Same-key complete-version replay returns the fixed original completion outcome. A fully scheduled completed session has no outstanding compensation and normal continue remains409 SESSION_CONFLICT; a failed next run is retried via that next session's continue endpoint.
- CompletionIntent adds optional server-only `reviewCompleted:boolean`, preserving Task 3 journal schema compatibility. Phase scheduled means downstream scheduling has been durably accepted and review complete. Phase committed can retain missing review/allocation effects; nextRunId remains its fixed pending identity once allocated.

Mixed review recovery remains:

```ts
recoverReviewMarkers(
  { review, versions, adaptive?, resolver?, learning, now, warn },
  (courseId, action) => lock.withLock(courseId, action)
): Promise<void>
```

Resolver methods:

```ts
new ReviewSourceResolver({ versions, adaptive? })
resolve(courseId, source, questionId): Promise<{
  question: Question; syllabusRevisionId: string; blueprintId: string; activityId: string | null
}>
contents(courseId, source): Promise<{
  activities: Activity[]; questions: Question[]; syllabusRevisionId: string; blueprintId: string
}>
```

Both return server-only original content. API consumers sanitizeQuestion before output. `normalizeReviewSource(record)` and `reviewSourceKey(source)` are exported from review-schema.ts.

Public DTO changes (all preserved old fields are optional for adaptive sources):

- ReviewQueueEntry adds `source: ContentSource`; `sourceSnapshotId?: string` remains on legacy entries.
- Review session entries add source and historical `syllabusRevisionId`, `sourceBlueprintId`, `sourceActivityId`; legacy persisted entries lacking those remain readable.
- ReviewSessionView adds `questionItems: Array<{itemId:string;source:ContentSource;question:SanitizedQuestion}>`; the old `questions: SanitizedQuestion[]` array remains for compatibility. Task 5 must select questions by itemId from questionItems because multiple runs can reuse questionId.
- CompleteVersionResult remains `{completed:true,endedAt:string,nextBlueprintId:string|null}`.

HTTP failure behavior: validation rejects409 VERSION_INCOMPLETE before durable completion; missing adaptive key rejects400. A crash/storage failure during intent/archive/session/run/progress core writes surfaces an error while keeping the journal for replay. Once core facts are durable, review or pending/bootstrap failure leaves the fixed completed result available and returns200; subsequent same completion key or explicit continue repairs outstanding effects. No raw failure details are added to DTOs.

## RED/GREEN and verification evidence

Commands ran in the authorized isolated worktree `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack`, using its existing dependency junction. Tests used only temporary runtime directories and explicit fake/null providers; no real AI, network requests, data/ writes, dependency install or root-workspace edits occurred.

1. Initial test command was accidentally launched at repository root and exited1 with ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND. Corrected cwd to apps/learning-studio before claiming any RED.
2. `pnpm test -- tests/adaptive/adaptive-completion.test.ts tests/review/source-resolver.test.ts tests/review/mixed-source-recovery.test.ts --maxWorkers=4`
   - Initial RED: 11 missing completion-method failures and 2 suites unable to import the missing resolver.
   - After minimal API skeletons, behavioral RED: 3 files/14 tests failed, showing wrong completion rejection, missing durable intent/archive, missing read normalization and absent historical resolution.
   - GREEN: 3 files/14 tests passed. Typecheck then found 2 assembly-name mismatches; both corrected.
3. `pnpm test -- tests/adaptive/adaptive-completion.test.ts tests/review/mixed-source-recovery.test.ts --maxWorkers=4`
   - RED: continue rejected a completed session instead of compensating; itemId-bound questionItems absent. A third failure was a test cleanup call to listJobs without required runId; corrected fixture, not treated as feature RED.
   - GREEN in combined review/acceptance/completion run: 8 files/55 tests passed; both typecheck configs passed.
4. Targeted `-t 'replaying downstream'`: RED showed completed run becoming completing after compensation crash. Fixed state monotonicity; subsequent combined GREEN passed.
5. Resolver integrity test: RED resolved a schema-valid edited legacy adjudication payload despite manifest SHA mismatch. Added identity/SHA/reference checks and centralized all review loaders. Combined GREEN: 8 files/58 tests passed; typecheck passed.
6. Added actual wrong/correct archive facts, missing sections/goals, final-version no-next and valid mixed old queue/session/marker bytes. Combined GREEN: 8 files/62 tests passed.
7. Targeted `-t 'untouched legacy marker'`: RED showed a new session copied from an old item missing its real historical revision. Start now resolves original source tags. This exposed the old 20-item test's nonexistent-question fixture; replaced it with a real immutable 25-question fixture. Combined GREEN: 8 files/62 tests passed; typecheck passed.
8. `pnpm test -- --maxWorkers=4`
   - Complete suite executed exactly once: 91 files passed/1 skipped; 690 tests passed/5 skipped; exit0; 25.44 seconds.
9. Final self-review found source-only legacy union items still being deduplicated by optional sourceSnapshotId in rebuild.
   - Targeted `-t 'legacy review rebuild deduplicates'`: RED got4 items instead of3.
   - Fixed legacy derivation to compare the normalized source key.
   - Final `pnpm test -- tests/review tests/acceptance/slice-sd.test.ts tests/adaptive/adaptive-completion.test.ts --maxWorkers=4`: 8 files/63 tests passed, exit0.
   - Final `pnpm typecheck`: both main and server configs passed, exit0.
   - Final `git -c safe.directory=... diff --check`: passed, exit0.

## Scope and remaining integration

- No unresolved test failure remains. Existing five skipped tests were preserved. The full suite result preceded the final one-line legacy source-key deduplication fix; its final targeted suite and both typechecks passed afterward. The complete suite was not unnecessarily repeated.
- App unified startup ordering remains Task 5: attempt intent replay -> completion fact replay -> publication/jobs/bootstrap -> mixed markers. This task provides the exact lock boundaries and actual server injection.
- Client review types still declare sourceSnapshotId required and know only questions. Task 5 must update those types and render itemId-bound questionItems; server behavior is already covered through real HTTP and service/ filesystem tests.
- Tests prove protocol, durable recovery and historical content isolation using clearly marked fixtures. They do not establish real model teaching quality; real provider call count in this task is zero.


## Review fix round 1: frozen approved contract identity

Base: 1075baadb9701c6a07ba8f965250049653ed95ee.

Independent review identified that completion and adaptive generation still used ContractStore.readCurrentRevision and compared it to the activated syllabus' frozen contractRevisionId. Approving another current contract was permitted and retained the old approved package, yet incorrectly blocked the old run.

- Added `ContractStore.readByContractRevisionId(courseId, contractRevisionId): Promise<ApprovedContract|null>`. It validates course/opaque ID before addressing paths, scans only actual rev-N directories, reuses readRevision's course identity/schema/content SHA verification, checks directory revisionNumber identity and rejects ambiguous duplicate approved IDs. It never treats the opaque ctr identity as a rev-N directory and does not consult current.json.
- Adaptive completion and generation planContext both load the package named by the frozen activated syllabus contractRevisionId. An advanced current pointer does not change either the completion load/section policy or subsequent Activity/next Version planning input. A missing or SHA-invalid frozen package rejects; a newer valid current package is never substituted.
- The focused generation suite also exposed an existing stale queued startup bug: changing the opaque syllabus pointer while retaining revisionNumber let startup compensation create a new identity for the old rev-N package and call the fake provider once. Parent explicitly authorized the minimal related identity guard. earliestIdentity and planContext now compare the actual syllabus manifest identity to the pointer/run identity; the original test expectation remains zero calls and passes. Unified startup ordering remains Task 5.

RED/GREEN commands (apps/learning-studio cwd, existing dependencies, maxWorkers=4):

1. `pnpm test -- tests/adaptive/adaptive-completion.test.ts tests/adaptive/adaptive-generation.test.ts --maxWorkers=4`
   - RED: 3 failed/44 passed. New completion after current approval failed RECOVERY_REQUIRED; later Activity after approval failed CONTRACT_NOT_APPROVED; existing stale queued startup test observed1 fake plan call instead of0. Missing/SHA-invalid frozen package guards were already fail-closed under the old current-ID comparison and remain independently covered.
2. `pnpm test -- tests/syllabus/contract-store.test.ts -t 'frozen opaque' --maxWorkers=4`
   - Minimal API skeleton RED: historical opaque lookup returnednull while old approved package remained. Initial fixture also used an illegal hyphen inside one ctr suffix, causing a package verification error; corrected it before counting behavioral RED. Corrected run: 1 failed/2 passed/12 skipped.
3. After implementation: `pnpm test -- tests/adaptive/adaptive-completion.test.ts tests/adaptive/adaptive-generation.test.ts tests/syllabus/contract-store.test.ts --maxWorkers=4`
   - GREEN: 3 files/62 tests passed, exit0. Both main/server `pnpm typecheck` configs passed.
4. Final focused regression: `pnpm test -- tests/adaptive/adaptive-completion.test.ts tests/adaptive/adaptive-generation.test.ts tests/adaptive/adaptive-activation.test.ts tests/adaptive/adaptive-provider.test.ts tests/syllabus/contract-store.test.ts --maxWorkers=4`
   - GREEN: 5 files/74 tests passed, exit0; 6.25 seconds.
5. Final `pnpm typecheck`: both configs passed, exit0. Final `git -c safe.directory=... diff --check`: passed, exit0.

No complete-suite rerun was performed in this fix round, as requested. All added tests use temporary runtime packages and explicit fake/null providers. Real AI/network calls: zero; legacy data/ and the root workspace were untouched. Only the frozen contract lookup, the two consumers, related minimal syllabus identity guards, focused tests/fixtures and this report are in the fix commit.
