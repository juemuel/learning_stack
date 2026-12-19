# Prompt hardening round 4

Status: two-file revision passes focused verification and is ready for independent review. No deployment or runtime mutation was performed.

## Evidence and diagnosis

Read-only evidence: `../flow-54bd0445-aaf9-4aa2-a499-4a5599b7ca4c/candidate.json`. The final activity has three mathematically correct single-choice questions. Its device-operation paragraph and code block nevertheless claim a displayed positive result inconsistent with the given positive input sign, omit reproducible initial state/settings and residual-parameter handling, and its experiment adds an unsupported caveat that the relationship might change outside the demonstrated rate range. The parent supplied the device review; this task does not independently certify that device's exact keys.

The existing progressive helper requires independent formula recomputation, but lacks an explicit requirement to reconcile device display with algorithmic result under stated sign conventions and device state. The existing scope/necessary-condition rule also does not explicitly exclude unsupported speculation beyond an example's demonstrated scope. The smallest repair is one generic factual-consistency paragraph in the existing marked guidance, preserving all earlier requirements.

## Exact changed files

- `src/modules/prompts/activity-checkpoint-guidance.ts`
- `tests/prompts/progressive-checkpoints.test.ts`

Actual source root: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`.

The helper now requires explicit input sign conventions, initial state, clearing/resetting residual parameters, and any relevant modes, units and frequency settings. Each reported operation must be reproducible from that state, independently recomputed with signs/units, and consistent across calculation, display and interpretation. When exact keys or device behavior are unverified, the lesson may use checkable ordinary arithmetic-calculator steps rather than claim a named model necessarily displays a result. It also prohibits unsupported claims or speculation that a relationship differs outside the demonstrated range; such conclusions need an actual formula, verified fact or counterexample. Otherwise the text only states what was not demonstrated.

The new paragraph is shared across the same original draft/editor/assessment editable guidance parts. Assessment remains limited to existing permitted fields and preserves activity body, question quantity, IDs, order and bindings. It does not introduce a device name, amount, question, rate, new output field, normalization, scoring layer, AI call or gate.

Both accepted/development default JSON files remain unchanged, as explicitly scoped for this round. New node/profile tests compile **explicitly migrated** bundles; ordinary request compilation still does not migrate saved bundles. The parent can review and later apply the helper through its existing CAS migration procedure without restarting the service.

## RED → GREEN and compatibility

Tests were added before the helper change, then run against the actual C application with `D:/Dev/runtimes/node/current/node.exe`.

- `red.log`: 6 failed / 27 passed (33 total), 321 ms. All six accepted/development × draft/editor/assessment compiled-request regressions fail on the absent reproducible-device-state rule; the earlier 26 checks and new frozen-flow check pass.
- `green.log`: 33/33 passed (one test file), 294 ms. The six new tests exercise explicit pure migration plus real request compilation. They verify delivery of device-state/sign/result rules and evidence-bounded scope claims, protected text fields/non-text metadata, idempotence, and input immutability. Existing budget, formats, schema/layout, progression and assessment safeguards pass.
- `server-tsc.log`: `tsc -p tsconfig.server.json --noEmit` exited 0 with no diagnostics.
- The latest device-operation flow retains its original frozen prompt bundle hash and execution hash. Previous actual explanation/classification/numeric flow snapshots also remain valid. All snapshot reads are read-only.

No additional broad suite was run for this narrowly scoped prompt-only change. Tests prove instruction delivery and migration compatibility; they do not prove a fresh model-generated lesson is correct.

## Artifacts and remaining work

`changed-files.txt` gives the two exact source paths; `before/` and `after/` retain their full contents; `snapshot-manifest.json` provides SHA-256 hashes and confirms staged/actual after matches; `changes.diff` contains the full delta (`git diff --no-index` exit 1 denotes the expected differences). `manifest.json`, `sync.mjs`, `prepare-test.mjs`, and `prepare-helper.mjs` preserve the minimal procedure. No prior round evidence was overwritten.

Original AI outputs and raw/step evidence were not edited. No frontend, running service, runtime/configuration, live active/draft text or AI call changed. Independent review, any approved active/draft CAS migration, and a fresh real teaching acceptance remain with the parent task.
