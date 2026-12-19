# Business-stage display correction

Source HEAD 04493fd3d3ef03d76dcac075efa5354a2447ef3f; C worktree, apps/learning-studio. Changes remain unstaged. ALL SOURCE STOP.

Added pure frontend `prompt-flow-business.ts`: actual registry members project into seven adaptive or three compat stages, preserving member/edge/transition identities. Failure takes priority; successful condition plus skipped review work is skipped; mixed seeded materialization retains preceding-input provenance; missing records remain pending. Recovered interruption retains its real cursor and stops animation. Business edges animate only when the server's activeEdge actually crosses those groups; an internal active edge pulses only its containing stage. The compat registry currently supplied by the backend has 12 actual members, all retained once; adaptive has 25. No registry edits.

`PromptFlowExecutionCanvas.tsx` now renders Chinese business cards and purposes in a compact two-row adaptive layout (world height 344px), preserving pan/zoom/fit/follow and selected-member highlighting. Card clicks select a real failed/current member preferentially; group IDs never enter client.step. Draft completion says draft generated, awaiting editing, without claiming material quality. Finalization describes organizing/checking this trial, not publishing.

`PromptFlowRunPanel.tsx` uses Chinese start/phase/branch names. Sidebars show the business title, folded internal actions, selected real action, advanced technical identity, existing config/artifact/transition views and safeOps. Complete trajectory is grouped by business stage. Closing any internal member returns focus to the owning card. W1 partial GET, W2 nested diagnostic warning, frozen snapshots, async query/config protections and independent node trial remain unchanged. CSS adds business card/internal-action styles; mobile's 280px actual viewport rule remains intact.

Tests changed: canvas, run-panel, Page integration; added projection test. All five safeOps entry points, failed partial GET, compat members, close focus, skip/seed/failure/interruption and real edge attribution are covered.

Actual RED:

- `business-ui-red.txt`: current technical canvas failed 2 business UI tests / 29 skipped, 2 failed files, exit 1, 6.62s (25 cards instead of 7 and missing business sidebar entry).
- `business-projection-red.txt`: empty typed projection seam failed all 8 projection assertions, exit 1, 327ms; no missing-module failure was used as evidence.
- Initial integration had one ambiguous test query matching both sidebar and complete trace; the assertion was scoped to the actual sidebar. Production identity handling was not weakened.

Final focused command (`business-green.txt`):

```text
pnpm exec vitest run tests/web/prompt-flow-client.test.ts tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx tests/web/prompt-flow-step-details.test.tsx tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-canvas.test.tsx tests/web/prompt-trial-progress.test.tsx tests/web/prompt-client.test.ts tests/web/prompt-flow-business.test.ts --maxWorkers=2
exit 0; 9 files passed; 99 tests passed; 27.09s
```

`pnpm typecheck` exit 0 for both projects (`business-typecheck.txt`). `git diff --check` exit 0 (`business-diff-check.txt`; only LF/CRLF notices). Applicable React checklist: primitive effect dependencies, async guards unchanged, resize/listener cleanup preserved, plain accessible buttons, selected real member preserved. No dependency additions.

Isolated build (`business-build.txt`): `pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-business/isolated-web`, exit 0, 154 modules, 165ms. Assets `index-BZUjXyrS.css` and `index-nmLFxqog.js`.

Final source hashes: business-source-hashes.json. No backend/DTO/API/prompt/config edits, full suite, services, AI, live dist, agents or commits. Root's independent review and actual browser desktop/mobile/recorded failure-skip/config/independent-one-call acceptance remain pending; mocked UI tests do not claim those real browser results.

## Mixed seeded-input correction

After the requested correction, a group containing seeded inputs and actual successful work now shows `succeeded`, while preserving its independent seeded/source marker. Only terminal groups with no successful execution remain `seeded`; wholly skipped groups remain skipped. This corrects starting at course-outline: seeded outline-input-transfer does not conceal actual AI/decode/check/selection completion. Mixed seed plus executed materialization also completes truthfully; all-seeded preceding design remains seeded.

`business-seed-red.txt`: projection command exit 1, 2 failed / 7 passed tests, 317ms, both expected seeded-versus-succeeded mismatches. `business-seed-green.txt`: `pnpm exec vitest run tests/web/prompt-flow-business.test.ts tests/web/prompt-flow-execution-canvas.test.tsx tests/web/prompt-flow-run-panel.test.tsx --maxWorkers=2`, exit 0, 3 files / 42 tests passed, 3.06s. Prior 9-file / 99-test and typecheck evidence remains the immediately preceding broader check, not a claim of another broad run after this one-line correction.

`business-seed-diff-check.txt` exit 0. `business-seed-build.txt` isolated Vite command as above exit 0, 154 modules, 125ms; latest assets `index-BZUjXyrS.css`, `index-BUgFOQ8j.js`. Latest stopped source hashes are in `business-seed-source-hashes.json`; the previous manifest remains historical. ALL SOURCE STOP after this bounded correction; no extra services/AI/live builds/commits or scope added.
