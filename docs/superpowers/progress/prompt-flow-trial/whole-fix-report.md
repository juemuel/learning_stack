# Whole-review and browser fix report

Source: C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio, HEAD 1de5a6a9. Changes remain unstaged; no commits. Prior R1 latest-query ownership and R2 working-edit preservation remain in place.

## Changes

- `PromptFlowStepDetails.tsx`: read persisted details for executed running/failed/interrupted records even before completed output makes artifactAvailable true. Pending/seeded/skipped records without artifacts retain truthful absence and reasons. Selected records refresh when status/input/request/call-start/output/response checkpoint values change. Abort, generation, current identity and returned identity guards prevent stale async adoption. GET failures retain explicit retry; no start operation is invoked.
- Diagnostics use the actual producer `{draft, diagnostics:{ok:false,...}, warning}` shape and formal gate. The actual warning states that the draft needs editor repair and has not passed material quality. Other failed quality gates retain their own failure warning without falsely claiming editor repair.
- `PromptFlowRunPanel.tsx`: three main selectors and visible launch actions occupy the primary row, outside optional scrolling sections. Advanced input/preview content and combined frozen record/step trace fold separately. Custom input selection opens editing; preview opens its results; starting closes optional inputs. Working prompt baseline, processing dirty status and preview budget remain visible.
- `PromptWorkbenchPage.tsx`: flow mode initially folds prompt configuration into a summary that retains current working baseline and dirty status. Prompt mode exposes configuration as before.
- `styles.css`: optional input and evidence content get bounded scrolling; launch controls no longer have a 235px clipping scrollbar. The remaining flex space goes to the central canvas; primary controls adapt to narrower widths. No artificial 400px minimum is used to hide ancestor clipping.
- `PromptFlowExecutionCanvas.tsx`: locate-current-step and optional follow use the actual active/error/recovered interrupted identity. Automatic follow re-centers at readable zoom on actual progression and size changes. Manual pan/zoom/fit pauses follow; locating changes the camera only and preserves selected details. Resize observer and wheel listener clean up. Zoom-out uses width/2 for its x anchor.

Changed source: the five files above. Changed tests: `PromptWorkbenchPage.test.tsx`, `prompt-flow-execution-canvas.test.tsx`, `prompt-flow-run-panel.test.tsx`; added `prompt-flow-step-details.test.tsx`.

## Real RED and GREEN

`whole-fix-red.txt`: before W1/W2/B1 implementation, `pnpm exec vitest run tests/web/prompt-flow-step-details.test.tsx tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx --maxWorkers=2` exited 1: 3 failed files, 12 failed / 28 passed tests, 10.88 seconds. Producer-shaped fixtures include delayed persisted AI input/request, gateway failure, raw decode failure, interrupted recovery, checkpoint progression, absence and GET error. Flat diagnostics fixture was corrected to the actual nested producer shape.

`whole-fix-layout-red.txt`: before installing Page folding, `pnpm exec vitest run tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx --maxWorkers=2` exited 1: 1 failed / 1 passed files, 1 failed / 33 passed tests, 8.24 seconds. The missing flow-mode working/dirty configuration summary caused the expected failure. Camera follow/pause also has a behavioral regression; no jsdom layout geometry claim is made.

Final `whole-fix-green.txt` command:

```text
pnpm exec vitest run tests/web/prompt-flow-client.test.ts tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx tests/web/prompt-flow-step-details.test.tsx tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-canvas.test.tsx tests/web/prompt-trial-progress.test.tsx tests/web/prompt-client.test.ts --maxWorkers=2
exit 0; 8 files passed; 87 tests passed; 13.44 seconds
```

`whole-fix-typecheck.txt`: `pnpm typecheck` exited 0, both TypeScript projects passed with no diagnostics.

`whole-fix-build.txt`:

```text
pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/isolated-web
exit 0; 153 modules transformed; built in 136ms
assets/index-CZ7EH0Dm.css 29.07kB
assets/index-uk2LvWGE.js 483.82kB
```

`git diff --check` exited 0 (only existing LF/CRLF conversion notices). Applicable React checklist checked primitive effect dependencies, current async identity/generation guards, cleanup of aborts/listeners/resize observers and accessible plain buttons/checkboxes. No new dependencies.

## Remaining independent verification and stop

All three supplied browser screenshots were inspected. New frontend tests use actual producer-shaped mocked boundaries; no actual gateway/browser execution was performed by this implementer. Root must independently measure viewport and ancestors at 1440x900 (runtime target around 400px), visible launch actions, active-step follow, sidebar pan/zoom/resize and 390px overflow on the new isolated assets. Root also verifies actual delayed/failure/interrupted GET and repairable diagnostics. Those checks are not claimed by these tests.

Backend/shared DTO, completed-output artifact checkpoint semantics, real AI, services, live dist and formal runtime were untouched. No full suite was run: root's 1257 passed / 5 skipped remains pre-fix evidence. Final source hashes are in `whole-fix-source-hashes.json`. ALL SOURCE STOP after these checks; independent scoped final review and root browser/delivery gates remain outstanding.
