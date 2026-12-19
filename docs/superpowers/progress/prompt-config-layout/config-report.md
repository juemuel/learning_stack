# Compact prompt configuration and JSON preview

Source HEAD f9e2dbc5b37c626f845f9a94736a316212659722, C worktree/apps/learning-studio. Changes remain unstaged. ALL SOURCE STOP.

Changed `PromptWorkbenchPage.tsx`: one compact configuration section shows current editing baseProfile, dirty state and saved-draft state (absent / not enabled / enabled). Existing save/activate/discard logic remains. More operations contains reload and history restore; restore values/CAS remain unchanged, readable option labels use title/profile/time instead of raw revision identifiers. Duplicate baseline/default hash/status rows were removed. The preview entry remains available in prompt and flow modes. `PromptFlowRunPanel.tsx` retains the freeze explanation and processing-working state without repeating the prompt baseline.

Added `PromptConfigPreviewDialog.tsx`: native showModal/close dialog, exact readonly PromptBundle JSON (schemaVersion/baseProfile/texts), default current working, independent active/draft choices, absent draft disabled. Dirty working never borrows a saved hash; matching clean working can show its corresponding saved metadata. Revision IDs/hashes are in modal metadata. Source switching does not mutate working or make client calls. Native cancel stops propagation and closes; close restores opener focus. CSS bounds dialog/mobile dimensions and provides internal long-JSON scrolling; more-operations content is bounded separately. Existing business 7/3 projection, trial/query/resize/execution logic remains intact.

Changed Page tests; added dialog tests and a jsdom-only native lifecycle shim. Tests cover dirty versus active/draft JSON, actual metadata, absent draft, reopening reset, cancel/close/focus and both-mode entry. Prior save/enable/restore/query ownership regressions remain in the focused scope. jsdom does not prove browser top-layer focus trapping/layout; root checks those natively.

Actual RED: config-ui-red.txt exit 1, 1 failed / 29 skipped (missing preview entry), 2.70s. config-dialog-red.txt exit 1, 3 failed (typed empty dialog seam missing modal behavior), 1.35s. No missing-module error was claimed as RED. Initial focused integration's old B1 assertion was migrated from removed details/caption to the requested compact both-mode configuration behavior.

Final command (config-green.txt):

```text
pnpm exec vitest run tests/web/prompt-flow-client.test.ts tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx tests/web/prompt-flow-step-details.test.tsx tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-canvas.test.tsx tests/web/prompt-trial-progress.test.tsx tests/web/prompt-client.test.ts tests/web/prompt-flow-business.test.ts tests/web/PromptConfigPreviewDialog.test.tsx --maxWorkers=2
exit 0; 10 files passed; 104 tests passed; 8.35s
```

`pnpm typecheck` exit 0, both TypeScript projects (config-typecheck.txt). `git diff --check` exit 0 (config-diff-check.txt; LF/CRLF notices only). React checklist: no new async requests or listeners, source choice is component state, native cancellation does not bubble into canvas Escape behavior, opener connection checked, readonly JSON rendered as text.

`pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-config-layout/isolated-web` exit 0, 155 modules, 207ms (config-build.txt). Assets: index-Cc2DCDKl.css / index-CLGMkYCN.js. Final hashes: config-source-hashes.json.

No backend/contracts/dependencies, services, AI, live dist, full suite, agents or commits were changed/used. Root's independent review and real browser native modal/focus/long JSON/mobile/layout acceptance remain pending. ALL SOURCE STOP.
