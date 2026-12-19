# Task 2 implementation report

Task: activation hook, actual provider landing points, frozen generation jobs, single-Activity publication gate, recovery.
Base: 44695265 (product baseline 52fe021f).
Status: implemented; Task 3 answers and Task 4 completion intentionally remain separate.
Commit: 4f4d59141a0519193b20f155f9277061928cf551.

## What changed

- Actual SyllabusService activation calls adaptive prepareLocked after revision pointer commit and before terminal event. It creates one stable pending run/session. afterCommitted executes outside the lock on new activation and replay. Started-event startup reconciliation now holds the shared course lock before invoking prepareLocked.
- Actual buildServer shares adaptive/learning/progress stores before syllabus construction, installs both activation hooks and runs adaptive recovery after authoring/syllabus/legacy generation recovery. BuildServerOptions.adaptiveGenerator is an explicit seam. Any injected outline, contract or version seam without an adaptive seam forces adaptive null, regardless of ambient AI/fake environment. Default/missing runtimeMode keeps old generation behavior.
- Plan and first Activity are separate jobs. No second Activity job/body is generated speculatively. schedule/status reads do not start another body. Jobs/inputs precede external execution; execution uses the course lock only for allocation and publication, never for provider calls.
- Inputs freeze approved contract identity, blueprint/norms, plan/slot/history, every committed actual Attempt EvidenceRecord, evidenceState and remaining whole-version load budget. Wrong-then-correct records both survive; content-read without attempts records unknown mastery. Retry reuses the original job/hash/input even if later session attempts change.
- One Activity gate validates schemas, exact current slot/coverage, allocated sections, reference closure, unbound questions, completion rules, required rule judgment, unknown fields/answer payload leakage, local/same-run block/binding/question identities and prepublication cumulative load. It does not incorrectly apply every whole-version required section to each slot. Bare explanatory keywords are rejected; required short answers cannot enable AI grade upgrading.
- SemanticReviewer is optional. Provenance is passed only when the reviewer actually runs; otherwise not-run. The structural gate makes no numeric correctness claim. A wrong compound-interest derivation fixture demonstrates reviewer-enabled rejection versus observable not-run.
- Real AIAdaptiveGenerator exports plan/activity system prompts and request builders, uses the existing restricted HttpAIGateway/extractJson, and captures raw before parsing through a per-attempt withCaptureRaw instance. Diagnostic cap is 1 MiB, preserves valid UTF-8 prefixes, writes raw files with 0600 and containing directory with 0700 on POSIX, records truncation metadata and refuses to parse oversized responses. No raw text or path appears in JobSummary.
- Publication writes a full immutable candidate, commits run reference, then succeeds the job. Recovery handles queued requests, interrupted running requests, plan candidates/references and Activity candidates/references. Valid candidates/ref commits recover without another provider call; corruption or identity mismatch becomes recovery-required. Explicit retry also reconciles a candidate before any new external call.
- Previous-version context follows blueprint order and reads actual Activity teachingSummary through completed run completionArchiveId and archive.activityRefs. Task 4 can consume this immediately by writing the existing archive and marking the run completed; no old VersionStore seam is needed.

## Interfaces for Task 3 / Task 4

AdaptiveGenerationService constructor deps: store, syllabus, contractStore, learning, lock, generator (nullable), strategyName; optional semanticReviewer and crashPoint.

- scheduleBootstrap(runId: string): Promise<JobSummary>
- scheduleNext(runId: string): Promise<JobSummary>
- retry(jobId: string, key: string): Promise<JobSummary>
- statusForRun(runId: string): Promise<JobSummary> (pure read)
- startupRecovery(): Promise<RecoveryStats>
- prepareLocked(identity: RunIdentity): Promise<void> (caller already holds course lock; resolves earliest uncompleted blueprint)
- afterCommitted(identity: RunIdentity): Promise<JobSummary> (locks allocation, then schedules outside lock)
- executeAttempt(jobId: string): Promise<void> (process-local deduplicated executor; useful for deterministic draining/recovery tests)

Schedule returns the persisted queued summary and launches execution asynchronously. Failures persist safe codes; queued/running requests deduplicate. Calling scheduleNext with changed input for an existing natural key rejects 409; explicit retry instead reads original immutable input. Invoke scheduleNext only after Task 3 intent/evidence/progress commit, outside the course lock.

JobSummary: status plus optional jobId/slotId/errorCode. RecoveryStats: reconciled/resumed/failed/recoveryRequired counts.
AdaptiveJob adds candidatePlanId, retryKeys and createdAt to the required job fields to freeze plan identity, retry-key replay and stable ordering.
FrozenJobInput is discriminated by kind plan/activity; each contains context and prerequisiteRefs (snapshot IDs).

AdaptiveStore additions:

- listRuns(): Promise<VersionLearningRun[]>
- findRun(identity: RunIdentity): Promise<VersionLearningRun | null>
- listJobs(runId: string): Promise<AdaptiveJob[]>
- readJob(jobId: string): Promise<AdaptiveJob | null>
- saveJob(job: AdaptiveJob): Promise<void>
- writeInput(job: AdaptiveJob, input: FrozenJobInput): Promise<void>
- readInput(jobId: string): Promise<FrozenJobInput>
- writeEvidence(evidence: EvidenceRecord): Promise<void>
- readEvidence(runId: string, evidenceId: string): Promise<EvidenceRecord | null>
- captureRaw(jobId: string, attemptNo: number, text: string): Promise<void>

Evidence writes validate bounded server-only type and published source/session identity. Task 3 still owns legal-choice/answer validation and exact source/question addressing before committing evidence. scheduleNext verifies session Attempt/evidence IDs, result, timestamp, source, question and binding identity and freezes all actual records. The store never exports evidence as a learning DTO.

Quality helpers: validatePlan, validateActivity (optional published snapshots + semanticReviewer), loadCounts and remainingLoadBudget. Task 4 can reuse loadCounts for final cumulative load checks.

## TDD / causality evidence

1. Actual activation RED: expected 3 pending/hook observations, received [] (existing SyllabusService had no adaptive hook).
2. Initial 9 protocol tests RED against unavailable Task 2 modules, then exercised actual typed modules after implementation (initial dynamic import guards were removed).
3. Additional RED: explicit retry after immutable candidate timed out because it repeated provider and conflicted with immutable bytes; changed retry to reconcile first, now zero repeated calls.
4. Additional RED: capped Chinese raw response ended with replacement character because byte slicing split UTF-8; adjusted prefix boundary, now valid UTF-8 with truncation failure before parsing.
5. Additional RED: unsafe job ID input writer resolved instead of rejecting; writer now validates job schema before constructing input path.
6. Additional RED: completed previous run without archive could plan next version; context now requires frozen archive.
7. Additional RED: required explanatory accepted.values=[interest] was accepted; gate now rejects detectable keyword/short phrase explanations and AI grading upgrade.
8. Additional RED: started activation compensation could not append terminal event because prepareLocked ran without course lock; startup reconciliation now acquires lock.
9. Windows intermittent publication failure investigated with narrow repeated tests. Two of six runs reproduced EPERM rename of run.json in AdaptiveStore.saveRun after candidate creation. Cause was a brief destination read/scanner handle, not scheduling. Adaptive atomic writes now reuse existing bounded renameWithRetry; old fs-utils was untouched. Concurrent run readers/writer regression confirms parseable atomic files and final state. Temporary error/raw debugging output was removed.

## Verification commands and results

- pnpm test -- tests/adaptive/adaptive-activation.test.ts (initial RED, 1 expected failure).
- pnpm test -- tests/adaptive/adaptive-generation.test.ts tests/adaptive/adaptive-provider.test.ts tests/adaptive/adaptive-activation.test.ts (iterative RED/GREEN; final focused 28/28 before final additions).
- Narrow TDD commands with -t: required explanation; input writer|completed previous; startup activation compensation; bootstrap_replay (including six-run EPERM reproduction).
- pnpm test -- tests/adaptive/adaptive-generation.test.ts tests/adaptive/adaptive-provider.test.ts tests/adaptive/adaptive-activation.test.ts tests/syllabus/syllabus-activate.test.ts tests/acceptance/eager-version-generation.test.ts: 5 files / 48 tests passed (30 adaptive + 18 existing activation/eager tests).
- pnpm typecheck: both main/server TypeScript checks passed, including after readability-only cleanup.
- pnpm test -- --maxWorkers=4: 85 files passed, 1 file skipped; 613 tests passed, 5 skipped; exit 0, 27.32 seconds. Ran full suite once; log task-2-fullsuite.txt in this report directory.
- git diff --check: passed (only repository LF->CRLF informational warning).
- Real provider requests: 0. Tests used explicit offline providers or mocked gateway, no dependency installs/network.

## Changed files (all relative to apps/learning-studio)

src/modules/adaptive/adaptive-generator.ts
src/modules/adaptive/ai-adaptive-generator.ts
src/modules/adaptive/adaptive-quality-gate.ts
src/modules/adaptive/adaptive-generation-service.ts
src/modules/adaptive/adaptive-server-contracts.ts
src/modules/adaptive/adaptive-store.ts
src/modules/syllabus/syllabus-service.ts
src/server/app.ts
tests/adaptive/adaptive-fixtures.ts
tests/adaptive/adaptive-generation.test.ts
tests/adaptive/adaptive-provider.test.ts
tests/adaptive/adaptive-activation.test.ts

## Rulings and limits

- Async queued scheduling follows the existing generation pipeline and keeps activation responsive; callers consume status and explicit retry. Model failure never substitutes a handwritten teaching body.
- The prompt shares only the closed Activity/Question payload vocabulary substring of the existing Version prompt, avoiding duplicated schema drift while omitting its whole-version instructions.
- Task 3 learning DTO/routes, committed attempt intents, and Task 4 completion/review/archive derivation are not implemented here. Their committed session/evidence/archive interfaces are documented above.
- Numeric/semantic teaching quality is only claimed if a semanticReviewer actually runs. Structural coverage/section matching and bare-keyword detection are intentionally deterministic heuristics, not general semantic scoring.
- Integrity loss that prevents parsing run/job metadata is surfaced by the store; a global damaged-metadata recovery coordinator/UI is part of the later recovery task. Known candidate/input integrity mismatches are handled in this task as recovery-required.
- Legacy data/ was not edited or migrated. No dependencies, real-provider calls, Task 3 answers or Task 4 completion work were added.


## Task 2 review fix round 1

Review base: 4f4d59141a0519193b20f155f9277061928cf551.
Scope: two Important findings plus the suggested direct request-builder evidence assertion. No app/storage contract changes, no later tasks.

Important 1: retry reconciliation previously let corrupt candidate/input errors escape without persisting recovery state. retry now catches reconciliation/input integrity failures under the course lock, persists both job.status and run.state as recovery-required, then returns controlled 409 RECOVERY_REQUIRED. Subsequent retries reject the same controlled state. The shared locked helper is also used by startup reconciliation and pre-execution integrity checks.

Important 2: queued execution previously marked running and called the provider before checking current run/revision/prerequisites. It now reads and hash-validates the immutable input and calls assertLive under the shared course lock before marking running. The exact validated input is carried into lock-free provider execution. Stale preflight errors persist failed with their safe code; input/integrity failures persist recovery-required. Publication-time validation remains unchanged.

Minor: added a direct buildActivityRequest assertion that parses the actual request.user JSON and verifies wrong-then-correct answers, exact feedback, result order and known evidence state. This complements the service freeze test.

TDD evidence:

- pnpm test -- tests/adaptive/adaptive-generation.test.ts tests/adaptive/adaptive-provider.test.ts -t 'explicit retry persists|stale queued startup|actual activity request'
  RED: 3 failed / 1 passed / 26 skipped. Corrupt candidate/input returned raw integrity Error instead of controlled409; stale queued startup made 1 provider call instead of0. Direct prompt evidence assertion passed against existing builder.
- pnpm test -- tests/adaptive/adaptive-generation.test.ts tests/adaptive/adaptive-provider.test.ts
  GREEN: 2 files passed / 30 tests passed; exit0; duration5.35 seconds.
- pnpm typecheck
  Both main/server checks passed; exit0.
- git diff --check
  Passed; only informational LF->CRLF warnings.

No complete-suite repeat: the previous Task2 full result (613 passed / 5 skipped) remains the baseline; this round only modifies AdaptiveGenerationService and its generation/provider tests, as requested. No unresolved queued/failed-state regression was observed in the focused suite. No raw/error logs, network calls, data edits or dependencies were added.

Files: src/modules/adaptive/adaptive-generation-service.ts; tests/adaptive/adaptive-generation.test.ts; tests/adaptive/adaptive-provider.test.ts.
Fix commit: b1d049034c4e6ca2081474f5a42214c49e4e86d0.
