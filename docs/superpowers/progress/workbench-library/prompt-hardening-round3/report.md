# Prompt hardening round 3

Status: scoped implementation verified; independent review and any live prompt migration remain with the parent task.

## Evidence and scope

The source teaching review is `../teaching-review-cfa.md`, concerning the unchanged real candidate `flow-b1fb9463-d8dc-409c-9eff-766ca8cdaa83`. Its defects were numeric exact-answer equivalence, a global invariant incorrectly drawn from one experiment branch, and a sufficient lesson assumption described as a necessary mathematical condition. The candidate and all original raw/step evidence were preserved.

Only these four source files changed in `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`:

- `src/modules/prompts/activity-checkpoint-guidance.ts`
- `src/modules/prompts/defaults/accepted.json`
- `src/modules/prompts/defaults/development.json`
- `tests/prompts/progressive-checkpoints.test.ts`

The helper remains a pure, explicit migration of the original three editable guidance parts; compilation does not invoke migration. Existing `[progressive-checkpoints-v1]` markers and migration idempotence remain intact. No domain name, example value, interest rate, or reviewed answer is hardcoded in the new guidance.

## Changes

Single-result numeric exact short answers must state units, precision, rounding, and input format, consistently with actual computation and legal answers. Hidden accepted strings cannot silently impose trailing-zero or precision rules. Guidance explicitly states that `trim` does not implement numeric equivalence. Existing normalization and accepted values must cover common numeric equivalents consistent with the question, including equivalent trailing zeros; draft/editor prefer a contract-permitted choice question when reliable coverage cannot be achieved. Assessment can only repair existing allowed fields.

Every variable-experiment comparison branch must identify fixed quantities, changed quantities, results, and assumptions separately. Branch switches must restate their controls. A quantity fixed in one branch cannot become a claimed invariant of the entire experiment. Draft/editor and question review must independently recalculate actual formulas, values, and conclusions and compare the appropriate branch conditions against explanations, feedback, summaries, and `teachingSummary`.

Guidance distinguishes lesson assumptions and illustrative scope from the actual necessary conditions of a mathematical relationship. A sufficient range cannot be phrased as necessary; exclusive claims require justification against the actual formulas and counterexamples. This does not expand the frozen teaching scope.

The prior requirements remain: ordinary creation of 3–4 progressive checks, cumulative contract/remaining-budget priority, requested everyday scenes, actual transfer to an unshown situation, consistent classification dimension, bounded analogies, and explicit multi-result formats. Assessment preserves question quantity, IDs, order and bindings and can only modify existing permitted fields. No gate, AI call, normalization implementation, scoring schema, request layout, frontend, runtime, running service, or generated candidate payload changed.

## Verification

Tests were written before the guidance changes and compiled real draft/editor/assessment requests for both accepted and development profiles.

- RED: `red.log` — 6 failed, 20 passed (26 total). Each of the six new node/profile cases failed because the numeric-format instruction was absent.
- GREEN: `green.log` — 26/26 passed, one test file, 272 ms. Checks cover the new compiled-request instructions plus existing budget/format invariants, protected schema/layout, edit preservation, idempotence, and frozen snapshot hashes.
- Server TypeScript: `server-tsc.log` — `tsc -p tsconfig.server.json --noEmit` exited 0 with no diagnostics.
- `default-part-audit.json`: each profile changes exactly `activity-draft.system.guidance`, `activity-editor.system.guidance`, and `activity-assessment.system.01.guidance`; non-text metadata, protected schemas, request layout, and idempotence remain unchanged.
- Actual frozen prompt/execution hashes remain valid for the earlier explanation sample, the classification sample, and the reviewed numeric sample. Their snapshots were read only.

Commands ran against the actual C application with `D:/Dev/runtimes/node/current/node.exe`, using its linked modules. No additional broad test suite was required for this four-file prompt-only scope.

## Review artifacts and limitation

`before/` and `after/` preserve all four files, `changed-files.txt` lists exact source paths, `snapshot-manifest.json` records their SHA-256 hashes, and `changes.diff` contains the complete before/after delta. `manifest.json`, `sync.mjs`, and `generate-defaults.mjs` retain the explicit snapshot/generation procedure. No previous round evidence was overwritten.

The tests demonstrate prompt delivery and immutable contract compatibility; they do not claim that a fresh AI candidate meets teaching acceptance. Independent review, CAS migration of active/draft editable texts, and the next real AI demonstration remain pending in the parent task. No service restart is needed or was attempted.
