# Historical request oracle: diagnosis and narrow test fix

Status: D test-only fix applied; focused compiler/current-guidance tests pass 60/60. Parent owns the immediately following controlled full-suite run. No runtime, prompt/default, production compiler, environment, service or generated output changed.

## Root cause

The fixture was **not** excluded, incorrectly preserved or lost during consolidation. `inventory.json` classifies `tests/prompts/fixtures/committed-requests.json` as C-only/add-C-feature; `source-manifest.json` records its exact transfer. Current C, current D and the inventory all have SHA-256 `8a434fce3c3b4adaf5202de946345281fc84c809f46cf45dfad0d3cd27a3c7b8` (494,892 bytes).

The fixture is an intentional historical oracle. Its source IDs are accepted `3653eb9b` and development `0f432042`. `prompt-workbench/capture-baselines.mts` originally captured eighteen requests from original generators/builders with a capture-only gateway, not handwritten expected text. The test later kept comparing that oracle against current editable production defaults, even after reviewed progressive-checkpoint guidance was added. The mismatch therefore existed in that test assumption before the D move, not in the transfer or the original fixture.

Read-only diagnostics prove that current production differs on exactly six systems: activity-draft/editor/assessment in each profile. Every user field and all eighteen full requests outside the single appended `[progressive-checkpoints-v1]` block equal the original oracle. Those guidance changes were explicitly reviewed and recorded by the workbench-library prompt-hardening rounds.

The suggested earliest `prompt-workbench/task1-fix1-before` bundle files fail current strict part-catalog validation (`Unknown or missing prompt part`); that failed diagnostic is preserved in `../golden-baseline-first-source-error.log`. They were not blindly transferred or patched with current values. Later frozen pre-guidance bundles at `workbench-library/backend/before/src/modules/prompts/defaults/{accepted,development}.json` validate through the real current compiler and match **all 18/18 original requests exactly**. Their independent source hashes and complete per-node comparison are in `../golden-baseline-diagnosis.json`.

## Minimal fix

Only these D test files changed:

- `tests/prompts/fixtures/committed-original-bundles.json` (new): self-contained frozen inputs copied from the validated pre-guidance evidence, with the same original source IDs. These are compiler configuration inputs, not regenerated expected requests.
- `tests/prompts/prompt-compiler.test.ts`: the original eighteen-request oracle test now compiles those frozen original configurations. A separate current-production regression checks all eighteen requests against the original fixture after removing only the explicitly versioned checkpoint block. It requires exactly one opening/closing/matched block on each of the three intended nodes per profile, and zero blocks on every other node. Thus current compiler coverage is preserved rather than reduced to a historical-only test.

The original `committed-requests.json` bytes remain unchanged. Existing progressive-checkpoint tests continue checking the actual current compiled guidance, contract priority and immutable schema/layout/hash behavior; there is no generic wildcard allowing other prompt changes or a regenerated golden that hides unexpected output.

## Verification and artifacts

Original RED: parent `all-tests-controlled.log` reports 2 failed committed-baseline cases, 1,568 passed and 5 skipped; it remains unchanged.

Focused command, from the fixed D app:

```text
node_modules/vitest/vitest.mjs run tests/prompts/prompt-compiler.test.ts tests/prompts/progressive-checkpoints.test.ts --maxWorkers=4
```

`green.log`: **60/60 passed**, 2 files, exit 0, 605 ms. This includes historical exactness, bounded current production exactness and current checkpoint behavior. No additional unrelated testing or product work was added.

`before/`, `after/`, `manifest.json`, and `changes.diff` preserve the narrow patch and unchanged oracle hash; `git diff --no-index` exit 1 denotes expected differences. `apply.mjs` preserves the source selection and checks the original oracle hash after writing the two test-only files. The parent should include these two files in its final D source manifest before final full-suite/review completion.
