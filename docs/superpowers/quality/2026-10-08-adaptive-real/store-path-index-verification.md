# Store path index verification

Base source: 940e260d4d9c0ffeae96a6edafe07135f1078118. Store patch remains separate from the editor thinking change. Real sample18 cold-started base source; do not attribute its generation to this patch.

Scope and formal file design/plan gates: Yes by review_final. Actual source/test review: no Critical/Important findings; final committed-diff gate pending.

Commands ran in C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio, Node v24.9.0, using authorized normal exec_command escalation for isolated writes/test caches:

- pnpm exec vitest run tests/adaptive/adaptive-store-path-index.test.ts --maxWorkers=1: initial instrumentation errors corrected before production edit. Valid RED: 7 pass, 1 failed; nine warm run/session/job reads performed 36 real directory enumerations, expected zero.
- pnpm exec vitest run tests/adaptive/adaptive-store-path-index.test.ts tests/adaptive/adaptive-store.test.ts --maxWorkers=1: GREEN 21 pass, 2 files, 2.58 s. Warm target reads zero directory enumerations; listJobs only one jobs-directory read. Cross-instance freshness/discovery and target corruption/recovery/immutable checks pass.
- pnpm typecheck: exit 0.
- git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check: exit 0 after removing trailing blank line.
- pnpm exec vitest run tests/acceptance/adaptive-activity-learning.test.ts tests/acceptance/adaptive-activity-recovery.test.ts tests/web/adaptive-http-pages.test.tsx tests/adaptive/adaptive-attempt-recovery.test.ts --maxWorkers=1: 24 pass, 2 failed, 72.50 s. Learning and attempt recovery files pass. Recovery case "actual buildServer restart replays archive-before-session and preserves original completion time and review identities" times out at original 5000 ms. Web case "fresh React mount repairs HTTP completion after review storage failure without replaying learning" has failed=false assertion at line133 during original waitFor, plus afterEach cleanup hook timeout 10000 ms. No assertions/timeouts changed.

Conclusion: real filesystem enumeration work for repeated known-ID reads is eliminated without caching payloads. This does not establish storage discovery as the sole cause of broader HTTP/recovery latency or prove those suites fully passing. Warm reads validate their target rather than re-audit unrelated runs; listRuns retains full discovery. Unknown IDs are rescanned, known target corruption fails closed, and missing job path alone is invalidated and searched again. Root owns final full suite/UI and source commit coordination.
