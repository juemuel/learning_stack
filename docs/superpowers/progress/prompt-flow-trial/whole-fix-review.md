# Final frontend fix scoped review

**Spec: PASS. Quality: PASS for the scoped source/evidence review. No concrete source blocker found.** W1 and W2 are closed in the inspected patch. B1's source changes are coherent; actual layout, browser interaction and real HTTP failure/diagnostic acceptance remain root-owned gates and are not granted by this verdict.

Reviewed the stopped working-tree patch against HEAD `1de5a6a9be1f7906bd2eb88ccb94b8120de4543b` in `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. Read the final brief/package/report, original whole-review and fix brief, final component/page/style changes, the added StepDetails tests and changed regression tests, and relevant backend producer/store code. No product source edits, services, provider calls, tests, builds, commits or full-suite reruns were performed by this reviewer. The only write is this D-drive evidence file.

## W1: persisted details before completed output

- `src/web/components/PromptFlowStepDetails.tsx:16`–`:18` now uses the inverse of the server's intentionally-absent predicate (`src/modules/prompts/prompt-flow-store.ts:39`–`:44`). Running, failed and recovered interrupted records can be read despite `artifactAvailable:false`; pending/seeded and skipped-without-artifacts remain absent with their actual reason.
- Lines 20–29 refresh the selected detail on input/request/call-start/output/response checkpoints and status changes. Abort cleanup, generation checks, current run/step identity and returned identity checks retain stale-response protection. Lines 40–41 show read errors and an explicit GET retry. No start/preview/processing call occurs in this component.
- Lines 45–54 expose persisted input, request, raw and hashes with an explicit incomplete-output label. The renderer does not reconstruct missing payloads. Backend completed-output semantics remain unchanged at executor line 118, and the checked backend/shared tree has no difference from `d5fa277e`.
- Added `tests/web/prompt-flow-step-details.test.tsx` covers running input, delayed request, gateway failure, decode failure, recovered raw, selected checkpoint progression, absence and GET retry using the relevant producer shapes. Existing stale run/step response coverage remains in `tests/web/prompt-flow-run-panel.test.tsx:18`.

## W2: actual nested draft diagnostics

`PromptFlowStepDetails.tsx:31`–`:35` reads nested `output.diagnostics` and the formal gate, scoped by `templateStepId === "draft-diagnostics"`. Lines 43–44 show the producer's repair warning only for that diagnostic step and a separate failed-gate warning elsewhere. This matches executor lines 88–91; a final failed gate does not acquire editor-repair wording or approval. Tests now use `{ draft, diagnostics, warning }`, with separate final-gate negative wording coverage. The previous misleading flat `output.ok` fixture was replaced.

## B1: layout and camera source gate

- `PromptFlowRunPanel.tsx:143`–`:161` places the three primary selectors and start/preview controls outside the advanced input disclosure. Working baseline/dirty state remains outside it; choosing custom input opens the editing section, successful preview opens results, and start folds optional inputs. Frozen run evidence and trace remain available in the separate disclosure at lines 167–170.
- `PromptWorkbenchPage.tsx:140`–`:164` adds configuration folding with working baseline and dirty state visible in the summary. Active/saved revision information remains accessible in its body. Existing prompt-mode configuration behavior remains available.
- `src/web/styles.css:1068` onward removes the old clipped scrolling launch container and bounds optional input/evidence scrolling. The canvas receives remaining flex space. These source rules are sensible, but do not establish measured canvas height, visible controls or mobile overflow.
- `PromptFlowExecutionCanvas.tsx:25`–`:41` derives its camera target from actual active/error/interrupted-step identity, follows progression and viewport resizing, and cleans up the observer. Manual pan/zoom/fit pauses follow; locate-current changes only camera state. Active node/edge styling still uses server identities and stops during read interruption. Added behavioral tests check follow/pause/locate and selection preservation; they do not claim jsdom layout measurement.

## Prior protections retained

Page-owned query merging remains at `PromptWorkbenchPage.tsx:49`–`:62`, with the retained flow host using shared updates and enabled-mode control. `PromptFlowRunPanel.tsx:55`–`:89`, `:98` and `:127`–`:132` retain current query/flow identity checks, latest-query merging and GET-only restoration. Existing R1 tests remain in the final 87-test packet.

The prior R2 protection is specifically the flow transfer configuration: `PromptFlowRunPanel.tsx:114`–`:117` updates revision metadata but adopts a returned bundle only if current working content still matches the submitted snapshot. Save/activate/restore capture that snapshot at lines 181, 182 and 185. Deferred-success regressions for all three operations remain at `tests/web/prompt-flow-run-panel.test.tsx:82` onward. No regression to this reviewed protection was found.

## Evidence and limits

- Independently checked all 13 entries in `whole-fix-source-hashes.json`: all match the stopped source/tests, including the newly added StepDetails test.
- Read-only `git diff d5fa277e -- src/modules src/shared` from the app directory returned no changes. Working-tree status contains only five frontend source files, three existing frontend tests and the new StepDetails test. `git diff --check` exited 0; only LF/CRLF notices were emitted.
- Inspected actual `whole-fix-green.txt`: 8 files / 87 tests passed, 13.44 seconds. This is implementer-run evidence, not a new reviewer run. Inspected the actual typecheck log (both TypeScript projects, no diagnostics) and isolated build log (153 modules; `index-CZ7EH0Dm.css`, `index-uk2LvWGE.js`; built in 136ms). Their reported exit codes are 0 in the fix report. RED logs record the focused pre-fix failures.
- Existing targeted evidence and source inspection were sufficient for this narrow gate; no new uncertain behavior justified another regression run.
- Root must still establish actual 1440x900/390px geometry, launch visibility, camera/sidebar interactions, actual delayed/failed/interrupted GET display and repairable-draft diagnostics on rebuilt assets. This review does not claim a post-fix full suite, formal publication, real-provider execution, or teaching-quality acceptance. The old 1257-pass / 5-skip full-suite result remains pre-fix evidence.

No additional minimum fix is requested by this scoped review. Keep source stopped while root performs the remaining acceptance and delivery gates.
