# Configuration JSON tree and modal layout

Source HEAD ebd82dc56a8bbdae67bbc8bc95ccf1b2613a673b, C worktree/apps/learning-studio. Six files remain unstaged. ALL SOURCE STOP.

Added pure display `PromptConfigJsonTree.tsx`: recursive objects/arrays with type/count rows, correctly typed null/number/boolean/string leaves, native keyboard-accessible toggle buttons, root/texts expanded by default, long/newline strings collapsed into summaries and expandable to exact raw text. No prompt string is parsed as JSON. Array/serialized paths separate literal dotted keys from nested paths. Expand/collapse all clear manual overrides. React text rendering is used throughout, with no dangerous HTML.

Changed `PromptConfigPreviewDialog.tsx`: compact source/view controls, one-line read-only status, revision/hash in collapsed Version Information, default tree plus exact JSON.stringify raw view. Source switches and reopening reset source/tree defaults through session keys; toggling raw/tree retains tree expansion within the session. Native modal/cancel/close/focus behavior, true dirty/active/draft data and no-write behavior remain unchanged. CSS explicitly overrides global label column direction/alignment, bounds desktop/mobile dialog, reserves the reading area with independent scrolling and wraps expanded long text.

Tests: added tree test, updated dialog/Page raw assertions to select the raw view and expand actual metadata. Coverage includes primitive types, array indexing, dotted-path independence, native Enter/Space, literal HTML-looking text safety, exact multiline text, expand/collapse all, source/reopen reset and existing dirty/hash/save/query regressions. Real browser modality/geometry remains root acceptance, not a jsdom claim.

Actual RED: tree-ui-red.txt exit 1, 1 failed / 3 skipped, 1.41s (missing default tree). tree-component-red.txt exit 1, 4 failed, 1.44s (typed empty tree seam). No missing-module failure was claimed.

Final focused command (tree-green.txt):

```text
pnpm exec vitest run tests/web/prompt-flow-client.test.ts tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx tests/web/prompt-flow-step-details.test.tsx tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-canvas.test.tsx tests/web/prompt-trial-progress.test.tsx tests/web/prompt-client.test.ts tests/web/prompt-flow-business.test.ts tests/web/PromptConfigPreviewDialog.test.tsx tests/web/PromptConfigJsonTree.test.tsx --maxWorkers=2
exit 0; 11 files passed; 109 tests passed; 9.53s
```

`pnpm typecheck` exit 0, both projects (tree-typecheck.txt). Final `git diff --check` exit 0 (tree-diff-check.txt; LF/CRLF notices only). The final CSS-only explicit source-row direction/width override was applied after GREEN; no TSX behavior changed after that run.

Isolated build (tree-build.txt): `pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-config-tree/isolated-web`, exit 0, 156 modules, 127ms. Assets index-Dz7QNW1W.css / index-CM5cfzKd.js. Final manifest tree-source-hashes.json.

Applicable React checklist: top-level recursive component, encoded stable keys, local expansion state and reset keys, readonly rendering, native buttons instead of incomplete ARIA tree interactions; no new effects/listeners/requests. Backend/contracts/dependencies/API/AI/services/live dist/full suite/agents/commits untouched. Root independent review, real modal/mobile/scroll/layout acceptance and publication remain pending. ALL SOURCE STOP.

Mobile CSS follow-up: root's native interaction/browser and independent review passed; its 390px mobile.png exposed long-key wrapping caused by the fixed type/count column. Inspected that screenshot and changed only the <=700px toggle layout to a 12px arrow plus flexible key column, with type/count on the second row beneath the key. Desktop and TSX behavior are unchanged. No tests/typecheck repeated for this explicitly scoped CSS-only follow-up.

`git diff --check` exit 0 (tree-mobile-diff-check.txt). Isolated Vite build exit 0, 156 modules, 130ms (tree-mobile-build.txt), assets index-CN6itz4o.css / index-CF9Ai4Oz.js. Final follow-up source manifest tree-mobile-source-hashes.json supersedes the original snapshot for acceptance; all non-CSS hashes match. Root will perform the fresh native screenshot and scoped CSS review. ALL SOURCE STOP.
