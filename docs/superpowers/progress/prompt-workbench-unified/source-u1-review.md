# Unified workbench U1 independent scoped re-review

**Final Spec: PASS. Final Quality: PASS. U1 is closed; no critical or important finding in this correction.** This supersedes the blocking verdict in source-review.md for the updated frozen source. The prior review's other findings and review boundaries remain applicable; native browser acceptance and publication remain root-owned.

## Frozen identity and scope

Independently verified `unified-u1-source-hashes.json` SHA256 **FCB2018DD6440CC860AC6644995EF7E1ACE58DA1F2186AADA96CCCA02F1D520D**. All **10** actual source/test files match it. Comparing manifest entries to the original frozen manifest shows exactly **two changed files**: `src/web/components/PromptFlowRunPanel.tsx` and `tests/web/prompt-flow-run-panel.test.tsx`; the other eight hashes are identical.

Source root: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. Read-only Git checks confirm HEAD remains **43b759ff705802b7f0a89b2ff17e2d8f7bf8d79d**, with the expected eight tracked modifications and two untracked files. A command-local safe.directory setting was used after Git's ownership check; no persistent configuration, source, index or HEAD was changed.

Read the implementation report's U1 addition, actual component and three new regressions, baseline diff, prior source review, and recorded RED/GREEN/typecheck/diff/build outputs. No tests, builds, services, AI calls or agent dispatches were performed during this review. Only this D-drive evidence file was written.

## U1 closure

All source locations below refer to the source root above.

- `src/web/components/PromptFlowRunPanel.tsx:139` selects the effective upcoming scope from the frozen original intent only for unknown confirmation, otherwise from the editable form. This uses the same condition as the actual payload selection at `:159`; fresh input still comes from the current form at `:142`–`:144`.
- `:180` places that effective branch and start next to the explicit run/confirm button and labels new execution versus confirmation separately. A restored compat record therefore no longer labels a default adaptive submission as compat. Editing the next branch or start also updates the launch description.
- `:140` and `:181` separately describe the inspected record when its branch or start differs. `:114`–`:116` continue to derive the graph from the actual visible run. No effect synchronizes the frozen run into newer form edits or replaces the historical graph.
- `:182` explains later settings when unknown confirmation still uses a different frozen branch/start. `:159`–`:172` preserve original-key/input retry, cloning at the request boundary, generation/target guards, and the existing response handling. The correction adds derived display values and labels, not a new request or state controller.

The new regressions in `tests/web/prompt-flow-run-panel.test.tsx:147`–`:170` verify the three requested triggers against actual mocked POST arguments: restored compat record with default adaptive launch; a terminal adaptive record followed by a compat form edit while retaining the old graph; and unknown compat/version-content confirmation after an adaptive edit, with deep equality of both submitted payloads. Existing cases remain before these appended tests.

No change to query mutation or GET restoration is introduced by U1. The Page file containing dual-ID coordination, independent trial state and per-node previous/current comparisons is byte-identical to the previously reviewed frozen version. Snapshot selection continues to use visibleRun while upcoming submission uses form/frozen intent. No newly introduced unknown/query/snapshot blocker was found.

## Actual evidence inspected

- `unified-u1-red.txt`: **3 failed / 27 skipped**, **exit=1**; the three U1 feature regressions fail before the correction.
- `unified-u1-green.txt`: affected Page/Flow/unified scope, **3 files / 71 tests passed**, **7.87s**, **exit=0**.
- `unified-u1-typecheck.txt`: both TypeScript projects, **exit=0**.
- `unified-u1-diff-check.txt`: **exit=0**, line-ending notices only.
- `unified-u1-build.txt`: **156 modules**, **130ms**, **exit=0**; assets **index-3ryl2B8I.css / index-CYHowYL7.js**. CSS identity is unchanged.

These are independently inspected recorded results, not tests rerun by this reviewer. The earlier 12-file/120-test result belongs to the pre-U1 full prompt scope; the final U1 evidence is the narrower 3-file/71-test run above.

## Declined-to-judge

- Actual desktop/mobile layout, native focus/scroll behavior, and browser-visible scope labels: root owns native browser acceptance; this review checks source and recorded component tests.
- Recording-gateway request counts, complete flow/browser recovery, paid-provider output and teaching quality: no services, network runs or AI calls were performed here.
- Fresh full-suite success and formal runtime/publication: outside this bounded source correction. PASS closes the source-review blocker and does not assert these independent gates have completed.
