# V2 synchronization verification

Source base: 179a54a468abd097ec3737ed7439f5f64212df12. This patch changes only acceptance test support and V2 scenario structure, not production code or actual AI generation. Do not attribute sample18 or a viewer started at 179 to this later test commit.

Root-reported full baseline: pnpm exec vitest run --maxWorkers=2 at 179, 104 files, 879 passed / 5 skipped / 1 failed, 206.68 s. The sole failure was the combined V2 case exceeding its default 5000 ms (5310 ms); associated web/recovery tests passed in that run.

Read-only/transparent measurement before implementation: unchanged V2 case reached 32 real session GET calls / cumulative 1397 ms before its 5 s cutoff, alongside 13 real mutation calls / 2598 ms; filesystem reads/enumerations are reported in v2-synchronization-design.md and preserved in v2-original-polling-metrics.json. Durations overlap, instrumentation has overhead, and cutoffs represent incomplete flows; never sum these as critical-path time or claim a production speedup.

The first tracker candidate with both complete branches still in one test failed normally: learning first case 5088 ms, combined V2 5236 ms, both default 5000 ms. That original first case was never modified. A temporary measurement that also spied on executeAttempt collided with Vitest's shared spy object and produced recursive wrapping, zero observed jobs and an empty activity assertion; it is invalid and excluded from evidence. Capturing the real original method at module initialization and measuring internal execute separately removed that interference. A corrected measured combined V2 run passed once in 3.99 s with a late partial snapshot of seven GETs / 207 ms; this does not prove reproducible joint 5 s completion.

The final formally reviewed design decomposes the two independent V2 flows into it.each, each with fresh real server/root and its original default 5000 ms. Both still run complete HTTP V1-to-V2 flows. Both actual V2 blueprint goal and actual slot coverage equal the same independent frozen FakeOutline fixture goal; that is stronger than merely comparing two possibly wrong actual arrays. Correct and wrong-then-correct evidence sequences, wrong repair text, exact one/two activity readiness and all real HTTP calls remain; correct continuation text and HTTP statuses also receive assertions. This is independent scenario timing plus avoiding polling reads, not a production performance guarantee or an assertion that both routes together now meet the old joint deadline.

Test-only tracker: installs once, routes by runtimeRoot registered before buildServer, transparently calls and returns the real executeAttempt promise with original this, waits nested real execution promises, retains early rejection until wait, and restores the spy when all registered roots dispose. It never schedules jobs. Only V2 happy flows opt in; production, restart/close and recovery/browser transition tests retain their behavior.

Commands in isolated apps/learning-studio, Node24.9:

- pnpm exec vitest run tests/acceptance/adaptive-generation-tracker.test.ts --maxWorkers=1: clean RED, three expected assertion failures (nested wait, early rejection, root isolation). Initial RED unhandled-rejection noise was removed before that clean RED rerun.
- pnpm exec vitest run tests/acceptance/adaptive-generation-tracker.test.ts tests/acceptance/adaptive-activity-learning.test.ts --maxWorkers=1: intermediate combined candidate, 3 tracker passed, 2 learning timeout failures noted above.
- pnpm exec vitest run tests/acceptance/adaptive-generation-tracker.test.ts tests/acceptance/adaptive-activity-learning.test.ts tests/acceptance/adaptive-activity-recovery.test.ts tests/web/adaptive-http-pages.test.tsx --maxWorkers=1: final GREEN 19 passed, 4 files, 26.13 s. Includes untouched first learning case, both independent V2 cases and all existing associated recovery/web cases.
- pnpm typecheck: standalone exit 0.
- git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check: exit 0 after trimming only source trailing blank lines.

Temporary diagnostic setup/config/results were removed from the worktree after measurement; no unknown processes or other project files were touched. Final independent actual-code gate and committed-diff verification remain tracked through review_final. Root runs final complete suite with maxWorkers=2, then typecheck/build sequentially; this report does not claim that full run has occurred yet.
