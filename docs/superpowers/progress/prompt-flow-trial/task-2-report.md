# Task 2 frontend implementation report

Status: implemented; independent review pending. All product/test source writes stopped after focused GREEN, typecheck, isolated build and diff check. No commit. Backend source/sole shared DTO unchanged from root's reviewed d5fa277e.

Source: C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio. Evidence: this D-path directory. `task-2-source-hashes.json` records SHA256 for the 12 assigned frontend/test files at source stop.

## Result and boundaries

The explicit **提示词编辑 / 流程试跑** switch gives the execution graph the primary middle canvas. The original nine-node graph, shared prompt editor and independent single-node trial remain available. Flow nodes are registry identities and actual execution stepIds, never fabricated PromptNodeIds. Four-column serpentine layout preserves fixed sequential edges; the initial camera shows readable early stages, with full fit, anchor zoom, pan and keyboard navigation available.

Flow workspace starts loading only after explicit flow mode or flowId restoration. Once visited, the flow component stays mounted while hidden to preserve working transfer edits, sidebar width and an unknown original submission body/key. `enabled=false` stops hidden flow polling and animations; the old trial poller runs only in prompt mode. An explicit URL mode wins when both trialId and flowId exist. Restoring flowId only GETs. Mode changes and config edits cause no start/activation calls.

The complete backend-validated `FlowPreview.startContext` is viewable and can be copied into editable custom JSON. `processedSeed` is separately shown as actual/deferred transfer results. Optional history is explicit JSON; invalid JSON blocks requests without substituting a sample. Branches/starts, editable sources/pointers and selector operations come from the server registry/allowlist. Unknown counts display “待实际大纲/计划输出”. Real selectors and their generated/example/custom provenance are visible in preview/run details.

POST immediately shows submitting, freezes clones of the current working prompt and transfer bundles, and locks duplicate clicks. Unknown submission preserves the complete original clientRequestId/body even after edits and mode changes; only the explicit confirmation button reuses it. A known 4xx rejection remains actionable and does not offer unknown-key confirmation. A fresh explicit run after a terminal result uses a new key. Backend run hashes stay separate from ongoing working edits.

Polling uses server status, activeStepId and activeEdgeId; no browser timer advances execution. GET read failures stop node/edge motion, stop elapsed ticking, retain prior artifacts, and require explicit GET refresh. Fast processing steps remain in the complete clickable trace. Step details check both flowId and stepId, including record.stepId, use request generation/cancellation, and suppress obsolete results immediately during a selection render. Actual transfer output is the nested `detail.output.output`, while complete output retains changes/source/pointer/value/hash. Raw response, input/output/request/response hashes, normalization, gate output, skipped reasons and diagnostic warnings are inspectable. `ok:false` diagnostics say “发现问题，交编辑器修复”, not material approved. Final structural/deterministic scope and semantic `not-run` are explicit.

Transfer management remains independent of prompt revisions: save only creates a draft, activation is explicit, history restore only creates a draft. The request carries the actual expected draft/active IDs. CAS errors preserve working edits; explicit re-read refreshes state while retaining edits. Processing preview uses the same typed endpoint, takes explicitly selected example/custom input and never starts a flow. Fixed operation types/order and readonly decode/normalize/condition/gate remain code protected.

No backend/shared DTO edit, formal runtime mutation, paid AI/provider call, service start/stop, subagent, commit, full suite or live dist build occurred. Root retains independent review, full suite, real browser checks and formal 4450 delivery gates. The frontend tests use explicit typed boundary doubles; this is software verification, not AI content quality acceptance.

## Source files and interfaces

Created:

- src/web/api/prompt-flow-client.ts
- src/web/components/PromptFlowRunPanel.tsx
- src/web/components/PromptFlowExecutionCanvas.tsx
- src/web/components/PromptFlowStepDetails.tsx
- src/web/components/PromptFlowTransferEditor.tsx
- tests/web/flow-test-fixtures.ts
- tests/web/prompt-flow-client.test.ts
- tests/web/prompt-flow-run-panel.test.tsx
- tests/web/prompt-flow-execution-canvas.test.tsx

Modified:

- src/web/pages/PromptWorkbenchPage.tsx
- src/web/styles.css
- tests/web/PromptWorkbenchPage.test.tsx

All DTO types are imported from src/shared/prompt-flow-contracts.ts; Zod validates the returned workspace, preview, processing result, run and step detail before use. Missing validated startContext is rejected. GET identity is additionally checked. Error code/status/message survives into ApiError.

`createPromptFlowClient(): PromptFlowClient`:

| Method | Route under /api/prompt-workbench | Return |
| --- | --- | --- |
| workspace(signal?) | GET /flow-workspace | Promise<FlowWorkspace> |
| saveDraft(FlowSaveDraftInput) | PUT /flow-config/draft | Promise<FlowWorkspace> |
| activate(FlowActivateInput) | POST /flow-config/activate | Promise<FlowWorkspace> |
| restore(FlowRestoreInput) | POST /flow-config/restore | Promise<FlowWorkspace> |
| preview(FlowPreviewInput) | POST /flow-preview | Promise<FlowPreview> |
| processingPreview(FlowProcessingPreviewInput) | POST /flow-processing-preview | Promise<FlowProcessingResult> |
| start(FlowStartInput) | POST /flows | Promise<FlowRun> |
| get(flowId, signal?) | GET /flows/:encodedId | Promise<FlowRun> |
| step(flowId, stepId, signal?) | GET /flows/:encodedId/steps/:encodedStep | Promise<FlowStepDetail> |

Component props:

- PromptWorkbenchPage({client?: PromptClient, flowClient?: PromptFlowClient}); existing PromptClient unchanged. The optional flowClient supports isolated test injection.
- PromptFlowRunPanel({promptBundle: PromptBundle, client?: PromptFlowClient, enabled?: boolean}); enabled defaults true, page supplies current explicit mode. Owns working transfers, context/preview, independent config actions, run/submission/poll state and sidebar.
- PromptFlowExecutionCanvas({steps: FlowStepTemplate[], edges: FlowEdgeTemplate[], run: FlowRun|null, selected: string|null, onSelect(templateStepId), readInterrupted?: boolean}). Selection never changes execution cursor.
- PromptFlowStepDetails({client: PromptFlowClient, flowId: string, step: FlowStepRecord}). Retrieves only actual available artifacts.
- PromptFlowTransferEditor({id: TransferTemplateId, workspace: FlowWorkspace, bundle: FlowTransferBundle, onChange(bundle), client: PromptFlowClient}). Edits label and allowlisted typed mappings/selectors; owns independently guarded processing-preview state.
- FlowJson({title: string, value: unknown}) is a collapsible scrollable real-data viewer. FlowElapsed is internal, receives true server timestamps/duration and an explicit active boolean.

## Actual RED / GREEN / build evidence

Final assertion-level RED:

```text
pnpm exec vitest run tests/web/prompt-flow-client.test.ts tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx --maxWorkers=2
exit 1; 3 test files failed; 16 tests failed; 10.02 seconds
```

Recorded in task-2-red.txt. Initial missing-module/test-fixture import failures were corrected before this recorded run. Minimal unimplemented exported entrypoints allowed the tests to execute their assertions; no feature implementation preceded this 16-test RED.

Integration RED (task-2-integration-red.txt): old page tests stayed green while primary graph mode/restored-poller tests failed: exit 1; 2 failed / 20 passed. Lifecycle RED (task-2-lifecycle-red.txt) reproduced loss of local transfer editing and unknown submission when switching back to prompt mode: exit 1; 1 failed / 32 passed. This was fixed by preserving visited flow state with explicit disabled polling.

Final focused command:

```text
pnpm exec vitest run tests/web/prompt-flow-client.test.ts tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-canvas.test.tsx tests/web/prompt-trial-progress.test.tsx tests/web/prompt-client.test.ts --maxWorkers=2
exit 0; 7 test files passed; 61 tests passed; 9.49 seconds
```

Recorded in task-2-green.txt. Includes original graph/resize/independent-trial progress/client tests plus new flow behavior, CAS lifecycle, same-key confirmation, working freeze, per-run/per-step stale detail protection, invalid history/custom JSON, stale preview and polling cleanup.

```text
pnpm typecheck
exit 0; tsc --noEmit and tsc -p tsconfig.server.json --noEmit
```

Recorded in task-2-typecheck.txt after the final expanded tests. No diagnostics.

```text
pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/isolated-web
exit 0; 153 modules transformed; built in 177 ms
```

Recorded in task-2-build.txt. Output: isolated-web/index.html, assets/index-BjuC5wZz.css (27.14 kB), assets/index-w8YsNZ4G.js (480.94 kB). No live dist/web overwrite.

Fresh `git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check` exited 0. Git emitted normal LF/CRLF conversion warnings only; no whitespace diagnostics.

## Accessibility, cleanup and limits

Source inspection and focused tests confirm keyboard pan/zoom/fit, actual step selection, primary canvas placement outside aside, old resize behavior and preserved local edit state. New sidebar reuses PromptSidebarResizeHandle with pointer/keyboard behavior and measured desktop/mobile width clamps; selection focuses close, close/Escape returns focus to the selected graph button. Sidebar JSON and artifacts scroll; preformatted hashes/text wrap instead of widening the page. At <=900px the sidebar overlays the canvas, and <=700px controls use two bounded columns.

Both node pulse and edge dash animation have prefers-reduced-motion overrides. The phase live region is separate from elapsed output (aria-live=off), so per-second time updates do not announce a phase. Terminal elapsed values use server duration. The elapsed interval is cleaned when inactive/unmounted. Flow GET schedules its next timeout only after a valid current response, aborts its fetch and clears the timeout on hidden mode, flow change or unmount. Workspace and detail reads abort on unmount/change; generation/identity guards additionally reject injected clients that ignore AbortSignal. Native canvas wheel/resize listeners and ResizeObserver are cleaned.

Actual 390px overflow, reduced-motion visuals, drag/pointer capture and formal browser interaction remain root's browser acceptance checks. No browser/service was launched by this implementer. CSS/source inspection is not represented as browser validation. No real AI semantic quality was evaluated; semantic remains not-run.

## Review fix round 1 — source stopped, re-review pending

Read the complete task-2-review.md and verified both blocking interleavings before changing product source. Fixed R1 and R2, plus the two scoped minor suggestions. Root's staged baseline was left intact; only the five files below have an unstaged fix packet. No backend/shared DTO, services, AI/provider, full suite, commit or additional agent was used.

### R1: current query ownership and independent identities

PromptWorkbenchPage now owns a latest-query ref and a merge operation that reads that ref at completion time, updates it synchronously, and changes only the relevant execution parameter. Single-node submission removes/sets only trialId. A returned trial never chooses the graph mode or removes flowId/unrelated parameters. Page unmount/request generation guards reject obsolete single-node responses.

The flow panel uses the same page query owner through optional `updateSearch(change): URLSearchParams`; standalone mounts retain their local latest-query fallback. This extra prop is an integration callback, not a new API/DTO. A second real RED test showed why separate latest refs were insufficient: when both independent POST promises resolved within one React batch, one completion lost trialId. Sharing the synchronous query owner resolves both IDs against the actual last merge without relying on the captured functional setSearch closure. Flow start selects flow mode only at the explicit user action; a late flow success sets only flowId and preserves a later prompt-mode choice.

A retained flow is displayed only when URL flowId matches its run. Deliberately removing the identity therefore removes active animation/timer/display rather than retaining a running snapshot with no GET owner. Missing identity clears obsolete reading/error state. Restoring either resulting identity remains GET-only, and only the selected mode polls.

Deferred regression coverage now includes running flow → prompt → successful independent trial → flow GET terminal; refresh of the resulting URL with zero POSTs; late single-node POST after switching to flow and changing an unrelated query; deliberate flow identity removal; concurrent independent POST completion after the user's latest mode is prompt; and late flow POST after returning to prompt with GET only on later flow reentry.

### R2: newer working transfer edits survive successful writes

Each save/activate/restore captures the submitted working signature before awaiting its request. Returned revision metadata is always adopted. A functional working-state update replaces the bundle only if current working still matches that submitted signature; newer label, mapping or selector edits remain intact and dirty against the newly returned saved baseline. Controls remain editable during the write and during a running flow, so the next-run working editing behavior is preserved.

Three separately executed deferred cases cover save, activation and history restore. Each edits label and userBrief mapping while the write is pending, resolves a correctly saved older bundle, then checks newer working values, updated revision metadata, dirty state and blocked activation of unsaved edits. Existing CAS conflict and frozen-running-snapshot tests remain green.

### Scoped minor fixes

Selector shortcuts are filtered to actual steps in the current applicable graph, so compat offers its real version selector without a dead slot shortcut. Flow sidebar section controls now use ordinary buttons in a labelled group with aria-pressed; the implementation no longer claims incomplete tab/tablist semantics. Existing prompt-editor tab behavior is untouched. Corresponding focused tests verify both changes.

### Changed files in fix 1

- src/web/pages/PromptWorkbenchPage.tsx
- src/web/components/PromptFlowRunPanel.tsx
- src/web/styles.css
- tests/web/PromptWorkbenchPage.test.tsx
- tests/web/prompt-flow-run-panel.test.tsx

### Actual fix evidence

Initial deferred RED command:

```text
pnpm exec vitest run tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-run-panel.test.tsx --maxWorkers=2
exit 1; 2 files failed; 8 failed / 41 passed tests; 8.07 seconds
```

task-2-fix-1-red.txt records all six blocking R1/R2 interleavings failing, the ordinary-button semantics failure, and the compat test's initially mismatched accessible label. That last test setup was corrected to the actual “编辑 版本选择器” label. With fixed source restored immediately afterward, task-2-fix-1-minor-red.txt separately proves the previous unfiltered compat behavior fails the corrected regression: exit 1, 1 failed / 1 passed / 21 skipped tests. The skips are the explicit `--testNamePattern 'review minor'` filter, not omitted failures.

task-2-fix-1-concurrent-red.txt records the additional same-batch POST ownership failure against separate query refs: exit 1, 1 failed / 26 skipped tests, actual trialId null instead of trial-1. This was followed by the shared query-owner fix.

Final focused command:

```text
pnpm exec vitest run tests/web/prompt-flow-client.test.ts tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-execution-canvas.test.tsx tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-canvas.test.tsx tests/web/prompt-trial-progress.test.tsx tests/web/prompt-client.test.ts --maxWorkers=2
exit 0; 7 files passed; 71 tests passed; 11.26 seconds
```

Recorded in task-2-fix-1-green.txt. Both `pnpm typecheck` projects passed with exit 0 and no diagnostics (task-2-fix-1-typecheck.txt). The required isolated build also passed:

```text
pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/isolated-web
exit 0; 153 modules transformed; built in 136 ms
```

Recorded in task-2-fix-1-build.txt. Current isolated assets are index-B5BFGfI2.css (27.27 kB) and index-D0MDyTJP.js (481.40 kB); root should use this rebuilt index/assets for subsequent browser acceptance. No browser/service was launched here and no live dist was changed.

Fresh unstaged git diff --check exited 0; source then stopped. task-2-fix-1-source-hashes.json records all 12 frontend/test files at this new stop. Original report/log/hash files remain the original pre-fix evidence. Root's reported 1257 passed / 5 skipped full suite is explicitly **pre-fix** evidence; no post-fix full suite was run or claimed. Independent scoped re-review and root's browser/delivery gates remain outstanding.

## Whole-review and browser final-fix appendix

The complete final-fix changes, two actual RED results, final 8-file / 87-test GREEN, successful typecheck and isolated build, checklist and remaining independent browser/review gates are recorded in whole-fix-report.md. New isolated assets: index-CZ7EH0Dm.css and index-uk2LvWGE.js. whole-fix-source-hashes.json records the final source stop. Earlier logs and hashes remain historical evidence. ALL SOURCE STOP; no post-fix full suite was run, and root browser measurements remain independent acceptance work.
