# First learning acceptance synchronization verification

Base for this single-test scope: 8002b0cae3613b810d062764f621b876258173a5. Web exact UI-refresh synchronization has its own commit; this scope does not change it, any production module, shared fixture or tracker implementation.

Previously unchanged first learning test timed out twice in associated focused runs at the original 5000 ms body deadline and 10000 ms cleanup hook. Before this edit, latest result was 19 passed / 1 failed, 70.05 s, with that first test the only failure. Distinguish this from root's be999 complete run (883 pass / 1 fail / 5 skip), whose sole failure was the web completion-button DOM wait. Both histories remain valid and are preserved.

Transparent measurement of the still-unchanged first file (identical first-test bytes across be999 and 8002) passed once in 4.67 s. Five eventually waits performed [6,1,7,2,1] reads; last was listRuns. Initial polling lasted 214 ms, second activity polling 220 ms and third activity polling 51 ms, in addition to the three intentional non-generating views. Reading-complete POST took 1111 ms and review-session creation 592 ms. These timings overlap jobs and depend on machine state; they demonstrate extra polling and narrow headroom, not guaranteed production speedup. Raw events are learning-first-original-timing.json.

The independently reviewed single-test edit opts into the existing generation execution tracker. After each original actual mutation response, wait only for its already scheduled real job chain, then retain the actual HTTP/store read with exact readiness assertions. Activation and each successor require exactly 1, 2 and 3 activities. After complete-version, wait for the already scheduled next bootstrap before original archive/review assertions. The three explicit read-only views and provider input count remain; all original HTTP 200/409, source/body/idempotency key, evidence, archive, attempt, review original question/answer, version state and before/after legacy hash assertions remain. Whole single workflow still has default 5000 ms; no beforeAll move or scenario split. Recovery and web poll/fault tests are unchanged.

Commands in isolated apps/learning-studio:

- Original failed associated runs are the end-to-end RED; this change reuses already tested tracker semantics, so no duplicate seam tests were added.
- pnpm exec vitest run tests/acceptance/adaptive-generation-tracker.test.ts tests/acceptance/adaptive-activity-learning.test.ts tests/acceptance/adaptive-activity-recovery.test.ts tests/web/checkpoint-refresh-observer.test.ts tests/web/adaptive-http-pages.test.tsx --maxWorkers=1: GREEN, 23 passed, 5 files, 58.11 s. Covers first full learning route at original 5 s, two independent V2 routes, all web scenarios, both observer seam groups and all associated recovery cases.
- pnpm typecheck: standalone exit 0.
- git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check: exit 0. Actual tracked diff is only tests/acceptance/adaptive-activity-learning.test.ts; production paths have no diff.

Owned first-learning diagnostic setup/config/results were removed before the GREEN run; raw measurement was copied to D quality reports, and other root QA artifacts were not staged or modified. Formal file design/plan gate Yes. Independent actual single-test code gate requested before explicit-path commit. Root runs complete maxWorkers=2 suite and sequential typecheck/build afterward; focused GREEN is not a claim that that future complete run has already passed.
