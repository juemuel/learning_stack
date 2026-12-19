# Web final checkpoint verification

Base source: be999eb17dce3054b33913f8b1ca8a652587f272. Root full run: 883 passed / 1 failed / 5 skipped, 105 files, 215.37 s. The failure was first real-HTTP web scenario at original line52 findByRole completion button, default 1 s, immediately after final correct submit; afterEach also reached its original 10 s timeout. Root preserves the original failed full log. Do not mislabel the case's 18.61 s reported aggregate as a proven whole-test 15 s timeout.

The unchanged focused web measurement passed once in 8.90 s; final parsed POST took 266 ms and ensuing parsed GET took 38 ms. A 100 ms sampler saw the completion button about 410 ms after POST started. This does not reproduce or disprove the full-suite failure, nor prove production performance. It confirms that the current 1 s DOM wait encompasses the real asynchronous submit and refresh chain. Timing evidence is saved separately in web-final-checkpoint-timing.json.

The reviewed change affects only test support and first web mount: inject an observed real createLearningClient through existing clientProp; forward original method parameters/this and original Promise identities. Only target step-2-binding POST with activityCompleted=true arms its session's next getLearningView call; old in-flight/other-session reads cannot satisfy the gate. Wait for its real parsed GET body inside React act, then retain the original completion-button findByRole, its default timeout and the whole-case 15 s timeout. A false completion or either request rejection rejects the observer. Real HTTP, provider protocol, filesystem, generation polling, archive/review/fresh-tab/stale-binding assertions and other fault scenarios remain intact. No production code changes.

Commands in isolated apps/learning-studio:

- pnpm exec vitest run tests/web/checkpoint-refresh-observer.test.ts --maxWorkers=1: clean RED, all 4 expected assertion failures observed before helper logic.
- pnpm exec vitest run tests/web/checkpoint-refresh-observer.test.ts tests/web/adaptive-http-pages.test.tsx --maxWorkers=1: GREEN 8 passed, 2 files, 27.58 s.
- pnpm typecheck: standalone exit 0.
- Extra seam strengthening separated old/other/new GET deferred Promises. Its first text-based fixture edit was inconsistent, causing one owned Promise-identity assertion failure; this was corrected by replacing the full test block, not by changing expectations or production code.
- Associated run before that fixture correction: 14 passed / 2 failed, 47.79 s. The other failure was unchanged first learning acceptance case at its original 5 s limit, plus cleanup hook 10 s.
- pnpm exec vitest run tests/web/checkpoint-refresh-observer.test.ts tests/web/adaptive-http-pages.test.tsx tests/acceptance/adaptive-activity-learning.test.ts tests/acceptance/adaptive-activity-recovery.test.ts --maxWorkers=1 after correction: 19 passed / 1 failed, 4 files, 70.05 s. All 4 web, all 4 observer seam, all 9 recovery and both independent V2 cases pass. The sole remaining failure is unchanged first learning acceptance case, original 5000 ms timeout and cleanup 10000 ms timeout (case aggregate 15.009 s). Overall engineering validation remains pending; do not claim all tests pass.
- git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check: exit 0. Own diagnostic setup/config/results removed from worktree.

Formal design/plan gate Yes; independent actual-code review is requested for only three test paths. Root may separately authorize first learning happy-flow synchronization after its own reviewed design, retaining all original assertions and 5 s. Final root full suite/type/build and source attribution remain separate from this focused result.
