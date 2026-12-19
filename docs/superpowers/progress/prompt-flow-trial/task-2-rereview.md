# Task 2 scoped fix re-review

**Spec: PASS. Quality: PASS.** Original blockers R1 and R2 are resolved in the stopped fix-1 source. Both scoped minor suggestions are also addressed. No remaining actionable regression was found within this re-review boundary.

Reviewed `task-2-rereview-brief.md`, the original `task-2-review.md`, the five-file `task-2-fix-1-review-package.txt`, the fix appendix in `task-2-report.md`, the current complete page/run-panel/transfer-editor source and relevant regression tests, and the recorded RED/GREEN/typecheck/build evidence. Applied the React best-practices checklist to async ownership, state updates, cleanup and the changed accessibility semantics.

Source root: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. A fresh SHA256 check matched **all 12** entries in `task-2-fix-1-source-hashes.json`. A read-only diff of backend and shared source against `d5fa277e` was empty. At review time the frontend files were staged and there was no unstaged diff; root confirmed that it staged the fix packet after dispatch without changing source. The reviewed hashes therefore still identify the supplied fix packet despite its earlier “unstaged” description.

## R1 — PASS

`PromptWorkbenchPage.tsx:50–58` owns the latest query ref. Every page mode/identity mutation clones the current ref, applies its change, synchronously updates the ref, and then navigates. The callback supplied at line 169 lets flow and independent-trial completions share that same owner. An older async closure still reads the current ref when it completes; it does not resolve against its captured router search value. Two completions in one batch therefore compose through the synchronous ref, including the reverse completion order by the same code path.

The independent trial deletes/sets only `trialId` at lines 201/207 and checks page lifetime/request generation before accepting success or failure. Flow start selects flow mode at the explicit start action; flow success at `PromptFlowRunPanel.tsx:131` changes only `flowId`. Neither completion resets the user's later explicit mode, the other execution ID, or unrelated query parameters. The panel's standalone fallback at lines 57–62 independently clones its latest full query and synchronously updates its own ref and flow target, preserving its query fields without requiring the parent callback.

`visibleRun` now requires the URL identity to equal the run identity (`PromptFlowRunPanel.tsx:97`). Clearing the flow identity removes the retained active run from the canvas/timer/summary and clears obsolete read state. The GET effect retains identity checks, cancellation, abort and timer cleanup; hidden mode suppresses polling. Returning to flow mode with a retained matching identity performs a real GET and can observe terminal truth.

Inspected the actual regression triggers/assertions in `PromptWorkbenchPage.test.tsx:212–264`:

- A running flow is restored, the user switches to prompt mode and completes an independent trial, then returns to flow. The URL retains `flowId` and the unrelated parameter, and the second flow GET supplies the terminal result. Remounting the resulting URL invokes only the appropriate GET and neither POST.
- A deferred single-trial POST resolves after switching to flow and changing an unrelated query. Both identities, explicit flow mode and the latest unrelated value remain; the trial poller does not run.
- Removing a flow identity after a running GET removes active canvas styling and the retained frozen summary.
- Both independent POST promises resolve within one `act` batch after the user returns to prompt mode. Assertions require both IDs, prompt mode and the latest unrelated value, with only trial GET active.
- A deferred flow POST resolves after the user returns to prompt mode. Its identity is retained without selecting flow or starting hidden GET; reentry performs GET and reaches terminal state.

The same-batch regression is specifically supported by `task-2-fix-1-concurrent-red.txt`: separate query refs lost `trialId` (received null). The shared-parent implementation closes that demonstrated gap. The recorded same-batch test uses trial-then-flow resolution; reverse order was checked through the common merge implementation, not claimed as a separately executed test.

## R2 — PASS

`PromptFlowRunPanel.tsx:113–117` always adopts returned workspace/revision metadata and uses a functional working-state update. It replaces working only when current content still matches the signature captured before the request. Save, activate and restore each capture that signature before their await (lines 174, 175, 178). Later label, mapping or selector edits therefore survive, while dirty state is computed against the returned saved baseline. If no later content differs, normal adoption still applies. The editor creates new bundle objects; saving and flow submission clone their payloads, so subsequent edits do not mutate an in-flight request or frozen run.

The three parameterized deferred tests in `prompt-flow-run-panel.test.tsx:82–102` genuinely start save, activation and restore, then change both label and source mapping before resolving each request with older saved content. They assert the newer values, the returned revision identifier, dirty state and disabled activation of unsaved content. They also confirm the editing control remains enabled. The unchanged CAS-conflict test preserves local mapping edits; the running-flow test checks the submitted mapping remains frozen while working can change. Config editing remains available during normal execution as required.

## Scoped minors — PASS

Selector shortcuts are filtered against the actual applicable graph (`PromptFlowRunPanel.tsx:152`), so compat no longer exposes the absent slot selector. The corrected regression also opens the surviving version shortcut and checks its actual editor. The separate minor RED records the old slot shortcut remaining present, rather than relying on the original test's accessible-name mismatch.

The flow sidebar uses a labelled group of native `type="button"` controls with `aria-pressed` and matching selected styling (line 168 and the scoped CSS addition). It no longer declares incomplete tab semantics. Native buttons retain keyboard activation; the regression checks the group, selected state and rendered section. Actual browser focus/visual behavior remains root's browser gate.

## Evidence and limits

- Inspected `task-2-fix-1-red.txt`: 8 failures / 41 passes, including the three initial R1 cases and all three deferred R2 cases. The initial compat accessible-name mismatch and subsequent corrected RED are explicitly distinguished in the report.
- Inspected `task-2-fix-1-concurrent-red.txt` and `task-2-fix-1-minor-red.txt`, including their assertion failures and intentional filtered skips.
- Inspected `task-2-fix-1-green.txt`: **7 files / 71 tests passed**, duration 11.26 s. The implementation report records exit 0.
- Inspected `task-2-fix-1-typecheck.txt`: both TypeScript projects, no diagnostics; report records exit 0.
- Inspected `task-2-fix-1-build.txt`: 153 modules, successful isolated Vite build, 136 ms, assets `index-B5BFGfI2.css` and `index-D0MDyTJP.js`; report records exit 0.
- Root's **1257 passed / 5 skipped full suite is pre-fix evidence only**. This review does not relabel it as a post-fix result.

This was a scoped source/evidence re-review, not a fresh full feature review or browser acceptance run. No product/test writes, tests, builds, services, browser sessions, real/provider calls, new agents or commits were performed by this reviewer. Only this report was created. Root's broader whole-review, browser and delivery gates remain separate.
