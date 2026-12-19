# Unified prompt workbench independent source review

**Spec: FAIL. Quality: FAIL. One important source-proven blocker remains (U1 below); no critical finding.** Fix the launch-scope mismatch and obtain a scoped re-review before publication. Most of the approved integration is present and the targeted recorded checks pass, but those checks do not cover this trigger.

## Frozen scope and verification

Source root: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. HEAD independently verified as `43b759ff705802b7f0a89b2ff17e2d8f7bf8d79d`. Before reading implementation, independently hashed `unified-source-hashes.json`: **752759924D51ED9CB775A3E52D7B65AE8242EF283E34C08C494921B9C94975D8**, matching the supplied frozen identity. All **10** listed source/test file hashes match. Status showed eight tracked modifications and the two expected untracked files; no index/HEAD mutation was performed.

Read approved spec/plan and prior design/plan reviews, implementation-report.md, actual working source/diffs including new PromptReadableValue and unified tests, adapted old regressions, and real RED/GREEN/typecheck/build logs. No product source edits, tests, services, AI calls, builds or agent dispatches were performed. Only this D-drive review was written.

## U1 — Important / P2: make the visible launch scope match the next submitted flow

Primary location: `src/web/components/PromptFlowRunPanel.tsx:177`. Supporting locations: `:39`–`:40`, `:114`, `:139`–`:141`, `:156` and `:180`.

The prominent toolbar beside **运行流程试跑** labels its branch using `(visibleRun?.flowKind ?? flowKind)`, while the actual new payload comes from the separate editable `flowKind` and `startNodeId`. These default to `adaptive-activity` / `course-contract` and are not synchronized from a restored run. The settings that reveal the next payload are now collapsed by default.

Concrete trigger: restore `/author/prompts?flowId=<a completed compat-version run>`. The existing GET supplies a compat run, so the canvas has three compat stages and the prominent launch toolbar says **整版生成（兼容）**. Directly click the enabled run button. `start()` takes `input()`, which still submits **adaptive-activity / course-contract**. The displayed scope therefore says one version while the explicit action starts the different activity workflow. The same mismatch occurs after an existing terminal run when the user changes the next branch in settings: the toolbar continues to prefer the old run's branch. This is not a backend execution defect or an actual provider test; it follows directly from the separate state/read/render paths.

This conflicts with the approved plan's requirement that the main toolbar state the branch/scope for the explicit operation. Previously the launch controls exposed the editable branch directly; the new compact toolbar is now the visible description of that action.

Minimum fix: clearly label the launch action using the **effective upcoming payload** (current form for a new intent, frozen original intent for unknown same-key confirmation), and distinguish that label from the currently inspected frozen run when their scopes differ. Alternatively, safely initialize/synchronize form values from restoration without overwriting newer user edits, while still handling subsequent branch changes. Do not silently change existing frozen run state or weaken same-key recovery. Add focused regressions for a restored terminal compat run, a terminal run followed by a changed next branch, and an unknown submission whose original branch differs from later edits. Assert visible launch scope agrees with the actual submitted payload; no real AI is needed.

## Checks without another blocking finding

- **One graph and state ownership:** Page retains prompt/config/trial calls; FlowRunPanel owns flow/transfer state and actual member selection. Typed render slots supply prompt/test content without another controller. The old mode values no longer gate either GET loop and remain preserved by latest-query merges. The no-AI final stage receives null prompt identity and exposes no borrowed trial controls.
- **Real artifacts and failure selection:** Unchanged business projection still chooses the actual failed/current member. Sidebar uses that record for StepDetails; the component retains run/step returned-identity validation, cancellation/generation guards, checkpoint dependencies and explicit GET errors/retry. Pending/seed/skipped reasons are not replaced with examples. W1 partial input/request/raw and W2 draft/final warning distinctions remain. Complete immutable values stay in advanced details.
- **Readable summaries:** PromptReadableValue bounds depth/count/text and renders text without mutating data. AI string output gets only a labelled derived JSON preview; parsing failure leaves original raw accessible. No derived value is written into the record or sent downstream. Summary truncation does not remove the advanced complete JSON/raw/request/hash paths.
- **Independent trial behavior:** Page checks preview generation/form/node identity, trial POST generation/node identity and GET trialId. It freezes submitted input for unknown confirmation and disables confirmation from another selected node. Late completions update their node's stored result without automatically selecting a different sidebar. Restoration focus is one-shot and declines to replace prior user selection. Flow completion no longer clears a newer selected member.
- **Comparison:** `PromptWorkbenchPage.tsx:89`–`:95` and `:143`–`:161` retain observed current and terminal results per node. A new explicit start clones the prior terminal baseline and clears that node's current display; unknown same-key confirmation does not rotate the baseline. Polling updates current/last-terminal without changing the frozen previous comparison. Hash/source differences and input uncertainty are explicit; no history query or extra AI call is introduced. Current and prior failure states remain labelled.
- **Independent status versus flow:** The added card badge maps a trial node to its real business stage and does not alter flow status, activeStepId, transitions or edge animation. The page separately labels the global independent trial status.
- **Advanced capabilities:** All nine prompt descriptors remain in the auxiliary entry; protected parts still use descriptor `editable`, with variables/constraints folded. Real safeOps configuration, processing preview, CAS save/activate/restore, preserved newer transfer edits, configuration JSON, reload, traces, raw/hash details, no-AI finalization and resize handlers remain. Explicit restored auxiliary focus opens its entry before close returns focus there. Actual browser focus and disclosure usability remain root's gate.
- **Regression migration:** Reviewed adapted Page tests preserve config conflict, unknown-key, GET-only, pending/unmount, resize/focus, stale preview and shared-query assertions. Obsolete two-mode expectations are replaced with one-canvas and dual-GET expectations. The flow tests retain all five safeOps, deferred transfer save/activate/restore and detail identity/checkpoint tests. Existing default-open assertions were deliberately updated for the approved folds. U1 has no current regression.

## Evidence inspected

- `unified-red.txt`: **6 failed** feature tests after dependency restoration. The earlier environment failure is separately recorded and is not counted as RED.
- Additional actual RED logs: raw preview **1 failed / 6 skipped**; focus **2 failed / 7 skipped**; trial badge/summary **2 failed / 9 skipped**.
- `unified-green.txt`: **12 files / 120 tests passed**, 12.14s, explicit **exit=0**. This is the existing prompt scope plus new unified tests, not a full suite.
- `unified-typecheck.txt`: both TypeScript projects, no diagnostics, **exit=0**. `unified-diff-check.txt`: **exit=0**, LF/CRLF notices only.
- `unified-build.txt`: **156 modules**, successful isolated output in **137ms**, **exit=0**, assets **index-3ryl2B8I.css / index-CYAxvG5k.js**. Report discloses CSS badge sizing/file-tail cleanup after GREEN; final typecheck/build include them.
- Read-only diff against baseline is empty for backend modules, shared DTOs, web APIs, package manifest/lockfile, business projection, TransferEditor, SidebarResizeHandle and native configuration dialog. These boundaries were not reopened.

## Declined-to-judge

- **Actual desktop/mobile geometry, native modal/focus and disclosure scrolling:** source and jsdom evidence cannot establish pixels/top-layer/browser behavior; root owns native acceptance.
- **Actual recorded-gateway counts, refresh/network behavior and complete flow semantics in a browser:** reviewer did not run services or execute browser actions. The source/tests support specific invariants but do not substitute for root's recording gateway evidence.
- **Fresh full-suite status, real-provider output, teaching quality or semantic equivalence:** no full suite/provider calls were run, and software success does not demonstrate teaching quality.
- **Formal 4450 publication/runtime preservation:** no live assets/runtime were inspected or written by this reviewer. Publication remains blocked on U1 plus root's acceptance and safety checks.

No other critical/important finding is asserted by this bounded review. Keep source frozen except for the single owner's authorized U1 correction; then re-review its updated evidence without reopening completed backend work.
