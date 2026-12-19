# Final review unified fix report

Latest scoped follow-up (base02845e26): 740 passed / 5 skipped tests; both typecheck configs, build and diffcheck passed. The original736-test wave below is historical and missed the two combinations documented at the end.

Branch: codex/adaptive-activity-learning. Base: 0357f9232c1b933e17e5ab99b00bb706e8d48812.
Scope: the final review's three Important findings and two behavioral Minor findings; no design change, dependency, real AI request, legacy data write, root-checkout edit or .env copy.

## Finding 1: completion compensation is reachable

Learning GET adds only optional safe completion.status = not-started | pending | completed. Pending durable completion intents determine pending independently of endedAt. GET only reads; raw intents, Evidence and paths remain server-only. Historical DTOs with no completion field and legacy whole-version DTOs keep their prior behavior.

VersionLearningPage shows “完成收尾中” and “继续完成收尾” for pending completion before or after endedAt is written. It invokes the existing keyed continue route and refreshes GET. A 200 complete-version result with an incomplete review or next-run effect stays in the learning view with this action. Fully archived views say “已完成”; polling requires an unfinished session and an actual unfinished slot. Complete/pending views do not poll to perform compensation.

RED:
- pnpm test -- tests/web/adaptive-learning-page.test.tsx in the first three-file RED command: both endedAt=null and non-null pending views lacked the recovery button; the archived heading remained 学习中.
- pnpm test -- tests/web/adaptive-http-pages.test.tsx -t 'fresh React mount' --maxWorkers=4: three direct failures, completion was undefined after actual HTTP progress write, second review item write and v2 pending allocation faults (3 failed / 1 skipped).

GREEN:
- Actual React + real HTTP tests run real file stores with narrowly injected one-time saveProgress, saveItem and ensurePending failures. Clear cache/unmount/fresh mount reads pending then clicks continue; course progress, both review items and one v2 pending/bootstrap are restored. Original endedAt and attempts remain exact, v1 has exactly three provider body calls. The only post-completion HTTP mutations are complete-version and continue; no repeated answer/read action. Partial downstream 200 also exposes the button on the original mount. Repeated GET leaves persisted session unchanged and exposes no raw facts or grading payload.
- Tests cover pending before/after session close, fully archived no polling, old optional DTO fallback, historical archived entry and existing legacy page flows.

## Finding 2: immutable question semantics accompany each Evidence

The server-only ActivityContext evidence records are enriched at allocation with question prompt/type and choice ID-to-text mapping from the exact immutable source snapshot. Source run/session, activity, question and binding identities are checked; missing questions/bindings, mismatched snapshots, invalid selected IDs or rule-result mismatch fail before allocating a next job/provider request. Evidence storage schema and public learning/review DTOs are unchanged. All actual wrong and correct records remain in order.

The enriched context is serialized into FrozenJobInput before provider execution and included in the actual buildActivityRequest user payload. No correctChoiceId/accepted/feedback grading package is copied into the semantic question. The prompt instructs interpretation using question choices and preserves the next planned goal. Historical already frozen inputs may omit this additive semantic field; they retain their exact stored hash rather than receiving a silent input rewrite. New allocations always freeze validated question semantics.

RED:
- Initial evidence fixture used undeclared short-answer and timed out before the intended assertion. This was a fixture error, not counted as behavioral RED.
- Corrected to an immutable declared single-choice source: pnpm test -- tests/adaptive/adaptive-generation.test.ts -t freeze_all_evidence --maxWorkers=4: 1 failed / 24 skipped, actual request evidence.question was undefined.

GREEN:
- The source question now has a/b/c answer IDs and interpretable 100/120/121 choices. Two different wrong choices share “Try again” and both remain distinguishable by frozen prompt/choices, followed by the correct attempt. Same-job retry preserves both inputHash and the full actual request.user text even when later session records differ.
- Separate real-store negative cases reject missing-question, missing-binding, foreign-snapshot and invalid-choice without changing published refs or creating a next job. New server-only context never enters public DTOs; existing learning/review sanitization regressions pass.

## Finding 3: planning and publication keep the remaining route feasible

loadMaxima normalizes duplicate metric rules to the strictest finite maximum; null cannot erase a finite cap. Planning rejects more required slots than content-block-count permits, and the plan prompt states the minimum one-block-per-slot feasibility constraint. New Activity inputs freeze a consumable remainingLoadBudget after reserving one block for every later required slot. The activity prompt states this interpretation.

Publication recomputes caps from the frozen policy and immutable published history, reserves later required slots, and intersects them with the frozen input budget. This also protects historical inputs that predate budget reservation. Completion uses the same loadMaxima normalization. Existing deterministically countable metrics remain unchanged; LearningLoadRule keeps metric/target/maximum/unit and gains no minimum or generic domain counter.

RED:
- First combined RED run showed direct failures: 3-slot plan/max2 was accepted; duplicate maxima [1,3] became3; [1,null] became unlimited; a first 2-block candidate for a 2-slot/max2 route passed. A greedy-first real-service test also waited indefinitely for failure because the bad first candidate had published under the original gate.

GREEN:
- Infeasible plan failure leaves no plan/ref and invokes no body provider. Two- and three-slot publication reject consuming reserved blocks. A rejected first candidate leaves refs empty, and a compliant retry uses the same frozen budget/hash and completes every required slot and final archive. Duplicate finite/null matrices pass generation and completion equivalently, with no published identity replacement.

## Commands and complete results

All commands used apps/learning-studio in the authorized isolated worktree, explicit fake/null providers and fresh temporary runtime stores. No dependency install or provider network request.

1. Initial focused RED: pnpm test -- tests/adaptive/adaptive-final-fixes.test.ts tests/adaptive/adaptive-generation.test.ts tests/web/adaptive-learning-page.test.tsx --maxWorkers=4: 9 failed / 29 passed. Seven direct behavioral assertions failed; the evidence fixture error and greedy wait timeout are identified above.
2. Corrected evidence RED: 1 failed / 24 skipped. Actual HTTP completion RED: 3 failed / 1 skipped.
3. First implementation check: 27 failed / 45 passed because Windows CRLF prevented three multiline edits (loadMaxima export, GET status and polling guard). Corrected the editing mechanism; these were implementation-stage failures, not omitted regression results.
4. Full associated GREEN: pnpm test -- tests/adaptive/adaptive-final-fixes.test.ts tests/adaptive/adaptive-generation.test.ts tests/adaptive/adaptive-completion.test.ts tests/adaptive/adaptive-provider.test.ts tests/web/adaptive-learning-page.test.tsx tests/web/adaptive-http-pages.test.tsx --maxWorkers=4: 6 files / 72 passed.
5. Expanded semantics/source/duplicate budget verification: generation + completion + final-fixes: 3 files / 62 passed. Final reservation/live-200/zero-learning-POST checks: final-fixes + page + HTTP pages: 3 files / 18 passed.
6. Typecheck initially reported three test fault seam implicit-this annotations; explicit store types fixed them. Final pnpm typecheck: both main/server configs exit0.
7. This wave's ONLY complete suite: pnpm test -- --maxWorkers=4: exit0, 96 passed / 1 skipped files (97); 736 passed / 5 skipped tests (741), start18:43:09, duration32.36s. No hidden failing test or second full run.
8. Final pnpm build: exit0, 140 modules, web JS404.85kB / gzip120.27kB, CSS12.87kB / gzip3.15kB; server tsc passed. Final git diff --check: exit0 (Windows line-ending warnings only).

## Actual fresh service and documentation

New independent hidden Windows process PID37196 runs scripts/adaptive-acceptance-server.ts at http://127.0.0.1:4417, disposable runtime C:/Users/juemuel/AppData/Local/Temp/adaptive-ui-acceptance-sQy2Dn. Explicit fake contract/outline/adaptive providers; versionGenerator and answerJudge null; real AI0. Old4415/4416 processes were untouched.

Real HTTP activated the new course, submitted wrong then correct, completed the read-only step and final checkpoint, and archived v1. Latest URL: http://127.0.0.1:4417/learn/courses/c93645437fcba0fde/versions/v1. GET confirms completion.status completed, ready/planned/completed3/3/3, session sess-1498208afbe14704, run run-25590305d65f489f and original endedAt2026-10-08T10:45:02.709Z. Parent completed the independent current4417 in-app browser fresh-tab visual check: v1 · 已完成, 3/3 slots, expanded second Activity with wrong→right repair/table/formula, archive status and review link. Desktop client/scrollWidth1265/1265;390px viewport375/375, no page horizontal overflow. Viewport reset and tab marked deliverable. New screenshots final-archive.png and final-archive-mobile.png are committed beside acceptance; earlier screenshots remain historical. No subagent browser check is claimed.

ARCHITECTURE/README/acceptance now document status, immutable semantic evidence and reserved strict budgets with current counts. Tracked Task3/4/5 reports moved to permanent implementation-reports; identical ignored scratch originals remain for final review. This final report is also copied to permanent docs and scratch. Prior713/714 counts and screenshots are marked historical, not evidence for this new build.

## Limits and self-review

Self-review checked each finding against production diff, safe DTO field whitelist, immutable source membership, retry hash/text stability, normalized maxima and later-slot reservation. No unrelated dense-format refactor was included.

Explicit fake acceptance proves protocol/recovery, not real teaching quality or real semantic/network/limit behavior. LaTeX stays accessible text, not TeX layout. The stage remains one default learner, fixed route and single-process assumptions. Supported counters do not establish arbitrary domain quantities. Recovery covers the specified durable boundaries, not arbitrary whole-runtime corruption isolation. These limitations and their costs are recorded in acceptance; this fix wave does not expand them.

## Scoped follow-up after 02845e26: empty planning and historical recovery

Independent scoped re-review found two Important regressions left by the original fix. The736-test result did not cover an empty planning DTO becoming its first published Activity, nor a finite-budget old candidate being reconciled after later slots had already published. Completion UI and immutable question semantics were already addressed; this follow-up changes only the two new paths and their necessary regressions/fixtures/docs. The parent recorded Ruling6: the user's authorization to continue until acceptance takes precedence over a skill's one-wave limit; no scope expansion or additional subagent was used.

### Empty plan polling

The previous no-next-slot guard conflated slots=[] with a nonempty fully completed plan. It now stops only for ended sessions, pending completion or a nonempty plan whose slots are all completed. Empty queued/running planning views continue GET polling. The publication check safely handles an absent nextSlot. Failed jobs still receive no automatic retry POST, and full archive/pending completion still stops polling.

Controlled actual React page regressions start from empty slots queued/running with an authoritative preallocated session, then return the published first Activity on the next GET. Its body appears automatically; no start/generation/retry POST occurs. Existing completed/pending/failed behavior remains in associated tests.

### Historical candidate recovery with a finite budget

reconcile previously supplied every published snapshot except the current job as predecessor history. Once later refs existed, it subtracted their real blocks and reserved those slots again, falsely marking a valid completed run recovery-required. It now reads/verifies the full run once, selects the original predecessor prefix using frozen prerequisiteRefs and the frozen plan slot order, and passes only that history to the unchanged per-candidate quality gate. Missing/mismatched prerequisite references fail closed.

Full-run checks remain independent: published verifies each immutable source identity/provenance/hash, validateSnapshotConsistency checks the entire current run, block IDs remain unique, and loadCounts/loadMaxima enforce the whole-run finite maxima including later refs. Candidate/ref identity checks and assertLive for uncommitted publication remain intact. This does not waive the load gate or alter the frozen input/hash/remaining budget.

Real buildServer/HTTP restart tests use two required slots with a finite content-block-count maximum2 and one block each, complete/archive the run, and publish the next blueprint first Activity. First job variants succeeded and running cover normal historical replay and ref-before-success with later published refs. Restart preserves the complete run/session/archive/refs/endedAt, marks the first job succeeded and makes zero additional plan/body provider calls; keyed completion still returns the original result.

### RED/GREEN and final gates

- First RED command: pnpm test -- tests/web/adaptive-learning-page.test.tsx tests/acceptance/adaptive-activity-recovery.test.ts --maxWorkers=4: 4 failed /13 passed. Two page assertions correctly failed to see the first body after queued/running empty planning. Two recovery cases initially had a missing ProtocolProvider import caused by a test-authoring constant reassignment; those ReferenceErrors are not behavioral RED.
- Corrected recovery RED: pnpm test -- tests/acceptance/adaptive-activity-recovery.test.ts -t 'finite-budget completed' --maxWorkers=4: 2 failed /7 skipped; the actual restart changed state completed to recovery-required in both job states.
- Associated GREEN: pnpm test -- tests/web/adaptive-learning-page.test.tsx tests/web/adaptive-http-pages.test.tsx tests/adaptive/adaptive-generation.test.ts tests/adaptive/adaptive-final-fixes.test.ts tests/acceptance/adaptive-activity-recovery.test.ts --maxWorkers=4: 5 files/58 passed,10.45s,exit0.
- Final pnpm typecheck: both main/server configurations passed,exit0.
- Authorized final complete suite: pnpm test -- --maxWorkers=4: 96 passed /1 skipped files(97),740 passed /5 skipped tests(745),start18:56:51,duration33.72s,exit0. This is the one additional complete run after the two newly found regressions; the previous736 result remains reported above rather than being overwritten.
- Final pnpm build:140 modules,JS404.87kB/gzip120.27,CSS12.87kB/gzip3.15,server tsc passed,exit0. git diff --check passed.

A separate current-build server runs on4418,hidden PID52356,tmp runtime C:/Users/juemuel/AppData/Local/Temp/adaptive-ui-acceptance-jSJwAk. All provider seams remain explicit fake/null,real AI0; older services were untouched. Real HTTP activated and completed wrong→right/read/final/complete. Current archive URL http://127.0.0.1:4418/learn/courses/c93645437fcba0fde/versions/v1; session sess-cd2bd40b7d744fbd,run run-55757cc247694339,completion completed,3/3,endedAt2026-10-08T10:58:11.680Z. Parent independently verified the current4418 actual in-app browser: v1 completed3/3; expanded second Activity shows balance table0/100,1/110,2/121,LaTeX text,archive status and review link. Desktop1265/1265 and390px375/375 show no horizontal overflow; viewport reset and tab marked deliverable. New screenshots final-4418-desktop.png/mobile.png are preserved beside acceptance; previous4417 screenshots remain historical for the previous wave.
