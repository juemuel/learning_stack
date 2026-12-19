# Compact configuration and JSON preview independent review

**Spec: PASS. Quality: PASS for the bounded source/evidence gate. No concrete blocker found.** This verdict covers the stopped frontend patch; native browser modal behavior, actual desktop/mobile layout and publication remain root's separate acceptance gates.

Source HEAD independently verified as `f9e2dbc5b37c626f845f9a94736a316212659722`, in `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. Read review-brief.md, config-report.md, implementation.diff, final hash manifest, actual changed source/tests including the untracked dialog and shim, and RED/GREEN/typecheck/build evidence. No source edits, tests, builds, services, AI calls or broad reruns were performed by this reviewer. Only this evidence file was written.

## State and read-only preview

- `src/web/pages/PromptWorkbenchPage.tsx:141`–`:160` consolidates the configuration presentation. The summary distinguishes current editing profile/dirty state and absent, saved-not-enabled or enabled draft using actual revision equality. Full active and draft revision/hash metadata is available under explicitly named modal sources, rather than repeated in the primary controls. History labels change while option values remain the real revision IDs.
- `src/web/components/PromptConfigPreviewDialog.tsx:8`–`:10` uses the supplied working bundle directly for the default source, actual active/draft revisions for those choices, and no active fallback when draft is absent. Working metadata is attached only when not dirty and an exact bundle match exists. A mismatch conservatively displays no matching saved record; it does not claim a fabricated hash. Dirty working explicitly has no ID/hash at line 19.
- Lines 13 and 17 reset source to working on each opening and change only local source state. Line 21 serializes the actual selected PromptBundle as text in a focusable preformatted block. The component has no client, persistence or generation calls and no editing handler. No file is created by preview. Tests compare the actual JSON values and prove dirty working survives viewing active/draft without save/activate/restore/preview/trial calls.

## Native modal and focus

`PromptConfigPreviewDialog.tsx:13`–`:15` opens with native `showModal()`, initially focuses the close button, and uses native `close()`. Escape keydown stops propagation to the page's existing Escape/sidebar handler without suppressing the browser's cancel default. The cancel handler prevents its default, stops propagation and explicitly closes the dialog; close restores focus only to a connected opener. Closing by the button follows the same path. The accessible dialog title and source selector are present.

The standalone test exercises Escape propagation, cancel/close and opener focus; Page integration covers preview in both prompt and flow modes and retained edits after returning. The lifecycle shim explicitly emulates only show/close in jsdom and restores prototype descriptors after tests. These assertions do not prove browser top-layer focus trapping, native Escape event ordering or mobile touch behavior; root is checking those natively.

## Preserved actions and layout scope

Save, activate, discard, restore and reload retain their existing handlers, CAS fields, dirty/busy guards and conflict behavior at `PromptWorkbenchPage.tsx:144`–`:157`. Reload still replaces workspace metadata while retaining current working content. Page query ownership, flowId/trialId merging, trial submission/polling and mode behavior are unchanged in the diff. The run-panel delta is one explanatory caption; its async working-preservation, frozen submission and GET logic are unchanged. This review claims preservation of those existing behaviors, not new concurrency protection beyond the baseline.

`src/web/styles.css:1117`–`:1139` makes configuration actions compact, bounds the more-operations panel, constrains modal width/height to the viewport, and gives JSON its own shrinking scroll region with long-text wrapping. The dialog is styled as flex only when open, preserving native closed visibility. Existing mobile visible-flow page sizing/280px camera, business 7/3 projection, resize and reduced-motion rules remain. Source inspection establishes the intended constraints, not actual browser geometry.

## Evidence checked

- All **7** entries in `config-source-hashes.json` independently match the current stopped source/tests, including the untracked dialog, dialog test and lifecycle shim.
- Fresh read-only `git diff --check` exited 0 with only LF/CRLF notices. The diff against `f9e2dbc5` is empty for backend modules, shared contracts, web APIs, business projection, StepDetails, TransferEditor and ExecutionCanvas.
- Actual RED logs: **1 failed / 29 skipped** Page test for the missing preview entry; **3 failed** dialog tests against the empty typed seam. No missing-module error is treated as regression evidence.
- Actual `config-green.txt`: **10 files / 104 tests passed**, 8.35s. Actual typecheck log contains both TypeScript projects without diagnostics. Report records exit 0 for each. These are implementer-run logs inspected by this reviewer, not new reviewer test runs.
- Actual isolated build log: **155 modules**, success in **207ms**, assets `index-Cc2DCDKl.css` and `index-CLGMkYCN.js`; report records exit 0.

No further minimum fix is requested. Keep source stopped for root's native modal/Escape/focus, long-JSON scrolling and desktop/mobile acceptance. No full-suite, provider execution, publication or teaching-quality acceptance is claimed here.
