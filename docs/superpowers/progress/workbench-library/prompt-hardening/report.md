# Scoped prompt hardening after real acceptance

Status: implemented and verified in the approved C app source. Ready for root’s active/draft CAS migration and a fresh real AI acceptance run.

Evidence source: `../flow-ee5290ab-b228-474a-a124-8b3ebb1ea710/`. The actual flow already produced three questions in draft/edit/review; its final gate rejected an explanation-style short answer whose accepted values included a short label/template. Another question asked only for the meaning of a definition, rather than applying a rule in a new situation. The brief requested buying groceries/cooking scenes, while the edited content drifted to generic scenes. This change addresses those prompt defaults; it does not relax the gate or manufacture a corrected output.

## Applied changes

Changed exactly four source files, listed in `changed-files.txt`:

- `src/modules/prompts/activity-checkpoint-guidance.ts`
- `src/modules/prompts/defaults/accepted.json`
- `src/modules/prompts/defaults/development.json`
- `tests/prompts/progressive-checkpoints.test.ts`

The pure migration helper still replaces only its existing marked guidance block in the three editable parts. Both defaults are generated using that helper, preserving every other text, schema and layout.

New guidance explicitly aligns question type and judging method. Within allowed formats, recognition/application/explanation judgments favor concrete everyday single-choice or multiple-choice situations. Rule-judged short answers are limited to objective short values, labels or fixed sequences; their prompt may request only that result and cannot also request open explanation. Explanation cannot be reliably graded by exact rule matching. Accepted values must not be bare keywords, template explanations or padded text used to evade checks. Editor and assessment review must examine every accepted value against the actual prompt. Allowed formats and required short-answer `aiEnhanceFeedback:false` remain binding; no AI scoring is added.

Draft/editor also keep teaching prose, examples, experiments and questions within the explicitly requested everyday scene, subject to frozen slot/contract boundaries. The ordinary final checkpoint must actually apply taught rules in an undemonstrated new everyday situation, varying objects/conditions/consequences. Definitions, paraphrases and abstract meaning recognition do not satisfy transfer. Assessment checks the existing questions against visible frozen requirements and edited content, using only permitted fields; activity prose, quantity, IDs, order and bindings remain protected.

Existing 3–4 progressive defaults, cumulative whole-version question-count, remaining budget, empty format allowance and explicit-contract priorities remain intact. No gate/compiler/request-layout/frontend/live-runtime files changed, no AI calls were added, and no original snapshot/output was rewritten.

## Verification

- `red-three-nodes.log`: six independent compiled-request cases (accepted/development × draft/editor/assessment) failed for missing matching/scenario/transfer guidance; existing five preservation/default tests passed. The earlier two-case red run is preserved as `red.log`.
- `first-verification.log`: two assessment cases initially assumed the existing request contained the original brief. Inspection of `adaptive-request-layouts.ts` showed both assessment layouts carry goal, requiredCoverage, resolved formats, evidence state and edited content, but omit originalRequest/previousSummaries. No layout changes were made. The test and assessment wording now accurately reflect those inputs.
- `green.log`: **12/12 PASS**. Six actual compiled-node cases verify the new matching rules, accepted-value checks, no added AI grading, requested scenes and concrete transfer. Existing tests continue to verify idempotence, caller immutability, schema/layout/other-edit preservation, contract format/budget preservation and old frozen default hashes. A new check validates the real failed acceptance snapshot’s original prompt and execution hashes with the current code.
- `server-tsc.log`: `tsc -p tsconfig.server.json --noEmit`, **exit 0**, no diagnostics.
- `before/`, `after/`, `changes.diff`: full snapshots and exact source delta. `staged/`, `generate-defaults.mjs` and `sync.mjs` preserve the applied sources/generation/sync steps.

Remaining acceptance: prompt wording passing compilation does not prove the next AI output’s quality. Root will migrate active and draft with CAS/conflict protection, then run fresh real AI generation and review actual question types, all accepted values, requested scenes and genuine transfer. The existing assessment request cannot independently see a brief that upstream edited content/frozen requirements omit; draft/editor are therefore responsible for carrying that scene into the content supplied to assessment.

No Git metadata or commits were created. No subagents were used.
