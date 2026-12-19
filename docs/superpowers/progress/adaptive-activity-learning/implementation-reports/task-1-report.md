# Task 1 implementation report

Status: implemented and verified within Task 1 scope.

## Implemented behavior

- Added the fixed RuntimeMode, RunIdentity, ContentSource, ActivityRef, Slot, VersionTeachingPlan, VersionLearningRun, AdaptiveSessionRecord, AdaptiveAttemptRecord, ActivitySnapshot, AdaptiveLearningView and CompletionArchive contracts/schemas. CompletionArchive uses the Task 4 flattened RunIdentity and attemptIds interface.
- Added the server-only EvidenceRecord type in adaptive-server-contracts.ts for the Task 2/3 dependency. No Evidence API DTO or answer submission implementation was added.
- Added AdaptiveStore rooted at runtimeRoot/adaptive, including all Task 1 interfaces. ensurePending scans the exact identity directory while the caller owns the shared course lock; it never acquires a lock. A staged directory atomically exposes the pending run and session together. Pending session startedAt remains null.
- Paths validate safe identities. Mutable run/session writes preserve ownership identities; plan/archive/candidate writes reject differing bytes. Activity manifests bind identity, run/plan/slot, job/inputHash and content/questions SHA256. Reads reject malformed data, wrong source identity and checksum corruption.
- Added optional stored runtimeMode to activated syllabus content and explicit exposed runtimeMode in returned activated DTOs. Missing historical fields resolve to version-snapshot in memory without rewriting package bytes.
- Canonicalized new activation hashes to an explicit mode; omitted and explicit legacy modes replay the same new request. Historical no-mode hashes remain replayable only as legacy.
- Completed and started event replay rejects changed-mode bodies with 409. Started-event identity is checked before recovery mutates state. Immutable revision recovery preserves the selected mode.
- Strict activation HTTP body accepts only the two modes and rejects unknown fields. Client/page send the selected mode. The page defaults to 整版学习, offers 逐 Activity 学习 before activation, binds activation attempt keys to mode, and shows a frozen mode label after activation.
- Adaptive activation skips the old whole-version prefetch path. Task 2 will attach the adaptive bootstrap hook. Existing legacy prefetch remains unchanged.
- Existing SyllabusStore serialization/recovery already persists and reads content through the extended schema; no additional syllabus-store.ts change was necessary.

## TDD evidence and commands

All commands below ran from:
C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio

1. Initial RED:
   pnpm test -- tests/adaptive/adaptive-store.test.ts tests/adaptive/runtime-mode.test.ts tests/web/syllabus-course-page.test.tsx
   Exit 1. Both new adaptive suites failed to import the planned missing modules. Three UI assertions failed because the page omitted the default mode, had no selection radio, and could not change selection/key. Existing 12 UI tests passed. This is the task-plan requested missing-interface RED; it was an import failure for the store/schema suites, not a false claim of successful assertion execution.

2. First implementation verification:
   The same focused command initially failed on the identified Zod 4 restriction: omit cannot be applied after superRefine. Constructing the manifest from the unrefined base object fixed that import-time failure.
   The next focused run exposed strict RunIdentity parsing of a full run at the path boundary. Projecting the identity fields fixed the specific source.
   Final focused run at this stage: 3 files, 20 tests passed.

3. Additional started-event RED:
   pnpm test -- tests/adaptive/runtime-mode.test.ts
   Exit 1; 3 passed, 1 failed. The new test showed a changed-mode activation request against a started event resolved instead of rejecting, and recovery mutated the prior event. Added the identity check before reconcileActivate.

4. GREEN and syllabus regression:
   pnpm test -- tests/adaptive/adaptive-store.test.ts tests/adaptive/runtime-mode.test.ts tests/web/syllabus-course-page.test.tsx tests/syllabus
   Exit 0; 17 files, 169 tests passed.

5. Whole default suite:
   pnpm test
   Exit 1; 81 files passed, 1 failed, 1 skipped; 580 tests passed, 1 failed, 5 skipped.
   Failed existing test:
   tests/review/review-routes.test.ts > 复习 API：POST sessions（幂等 + 模式语义 + 上界 + 空队列，spec §3.2/§6） > 错题重练不受到期约束；无错题/无到期项 → 404 REVIEW_QUEUE_EMPTY
   Failure: default 5000ms timeout. A review completion hook also emitted an EPERM mkdir warning after the timed-out test's temp cleanup. No review code/test timeout was changed.

6. Timeout investigation:
   pnpm test -- tests/review/review-routes.test.ts
   Exit 0; all 8 tests passed (2.21 seconds total).
   pnpm test -- --maxWorkers=4
   Exit 0; 82 files passed, 1 skipped; 581 tests passed, 5 skipped (25.07 seconds).
   The isolated pass plus bounded-concurrency full pass supports resource contention as the cause of the default-concurrency timeout; it is an inference, not a proven platform diagnosis.

7. Added HTTP mode propagation/strict-body and committed-package recovery coverage:
   pnpm test -- tests/adaptive/adaptive-store.test.ts tests/adaptive/runtime-mode.test.ts tests/web/syllabus-course-page.test.tsx tests/syllabus --maxWorkers=4
   Exit 0; 17 files, 171 tests passed.

8. Final whole-suite verification after all changes:
   pnpm test -- --maxWorkers=4
   Exit 0; 82 files passed, 1 skipped; 583 tests passed, 5 skipped (25.15 seconds).
   pnpm typecheck
   Exit 0; both web/shared and server TypeScript checks passed.
   git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check
   Exit 0.

A formatting-only attempt to use the installed TypeScript package's createPrinter API failed because this TypeScript 7 package does not expose that API. No source changes were made by that attempt and no dependency was installed.

## Changed files

- apps/learning-studio/src/shared/adaptive-contracts.ts
- apps/learning-studio/src/shared/syllabus-contracts.ts
- apps/learning-studio/src/modules/adaptive/adaptive-store.ts
- apps/learning-studio/src/modules/adaptive/adaptive-server-contracts.ts
- apps/learning-studio/src/modules/syllabus/syllabus-schema.ts
- apps/learning-studio/src/modules/syllabus/syllabus-service.ts
- apps/learning-studio/src/modules/syllabus/syllabus-routes.ts
- apps/learning-studio/src/web/api/syllabus-client.ts
- apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx
- apps/learning-studio/tests/adaptive/adaptive-store.test.ts
- apps/learning-studio/tests/adaptive/runtime-mode.test.ts
- apps/learning-studio/tests/web/syllabus-course-page.test.tsx

## Constraints and concerns

- No data/ or user runtime records were written. Test fixtures only used OS temporary directories.
- No real provider requests; provider call count is 0. No new dependencies or package/lockfile changes.
- pnpm's first test invocation automatically checked the existing lockfile and refreshed installed packages using its configured behavior; the dependency manifest and lockfile remain untouched.
- Adaptive generation, jobs, intents, learning dispatch, review and full runtime assembly belong to subsequent tasks. Task 1 alone is the contract/store/mode selection layer.
- Tests use the required fake syllabus generator. The HTTP boundary test registers routes directly with the real service.
- Default high worker concurrency timed out one existing review test once. Final full verification uses --maxWorkers=4 without changing product behavior or tests.
- ActivatedSyllabusDTO.runtimeMode stays optional at the type boundary for historical/client fixture compatibility; SyllabusService explicitly returns it for every current or replayed revision.
- This report is under the intentionally ignored .superpowers/ directory and is not included in the product commit.
