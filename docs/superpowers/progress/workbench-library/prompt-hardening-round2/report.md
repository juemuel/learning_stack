# Prompt hardening round 2

Status: scoped source changes implemented; focused verification PASS. Ready for independent review. No restart, AI call, deployment, runtime/config mutation or generated-payload edit was performed.

## Evidence and problem

Read actual `../flow-750ab0d0-5219-40ce-8740-61cb18e04e43/candidate.json`. The process passed its gates, but independent teaching review rejected the sample. Q3 combines switching a computer off with physically leaving, without defining which object/dimension to classify; Q4 assumes borrowing entails a particular movement/boundary although borrowing need not imply leaving the library. Depending on the observer and dimension, inverse answers can remain reasonable. Q3 requests two labels but does not specify a separator, while trim-based accepted values omit common equivalent forms. The teaching summary infers necessary interdependence from deleting/changing a resting step in an analogy, exceeding what that example establishes. The sample is unchanged and this work does not publish it.

## Changes

Exactly four C app source files are changed, listed in `changed-files.txt` / `manifest.json`:

- `src/modules/prompts/activity-checkpoint-guidance.ts`
- `src/modules/prompts/defaults/accepted.json`
- `src/modules/prompts/defaults/development.json`
- `tests/prompts/progressive-checkpoints.test.ts`

The helper/defaults now express three general rules in the existing marked guidance block:

1. Classification/encoding must first specify the observed subject, system boundary and a single comparison dimension. Teaching, prompts, alternatives, answers, feedback and summary use that same dimension. Compound actions are separated into observable parts or the judged part is explicitly named; unspecified movement/location/state changes cannot be assumed. Necessary premises must be stated, and reasonable unexcluded interpretations must be checked against all options and accepted values before claiming a unique answer.
2. Analogies are limited teaching models rather than universal factual or causal proof. Deleting one step/changing order alone does not establish necessary interdependence. Teaching identifies the analogy’s scope/differences and what an observation supports or cannot establish; prose and summary preserve those limits.
3. Exact-answer questions with multiple results state result count, order and an unambiguous format. Accepted values cover common equivalent representations within existing normalization, including appropriate punctuation/space variants. Guidance explicitly explains that trim only removes leading/trailing whitespace and does not normalize internal separators/spaces. If common equivalent forms cannot be reliably covered, draft/editor prefer a contract-allowed choice question. Assessment repairs only existing permitted fields; no new hand-written grading layer, expanded formats or AI grading is introduced.

Existing 3–4 progression, explicit-scene adherence, actual transfer, contract/remaining-budget priorities and protected assessment prose/count/IDs/order/bindings remain intact. Marker names and explicit pure-migration behavior are unchanged. No topic-specific mechanical gate was added; the new rules contain no hardcoded subject labels or candidate answers.

## Verification

- `red.log`: **6 FAIL / 13 PASS** before production edits. Separate accepted/development × draft/editor/assessment compiled-request cases detect the missing new guidance; existing preservation/behavior/frozen-hash checks remain passing.
- `green.log`: **19/19 PASS**, including all six new node/profile cases, previous question/scoring/scene/transfer guidance, 3–4 and cumulative-budget priorities, idempotence, caller immutability, schema/layout/other-text preservation, and both real acceptance flows’ frozen prompt/execution hashes.
- `server-tsc.log`: `tsc -p tsconfig.server.json --noEmit`, **exit 0**, no diagnostics.
- `default-part-audit.json`: independently generated defaults change exactly the three editable guidance parts per profile; other parts, protected schemas and requestLayout remain unchanged; helper is idempotent.
- `before/`, `after/`, `changes.diff`, `staged/`: separate round 2 snapshots and exact delta. Prior `prompt-hardening/` and acceptance evidence directories were not overwritten. `generate-defaults.mjs` and `sync.mjs` preserve generation/sync steps.

## Next step and limits

Root handles independent review, CAS migration of active/draft text and any subsequent real AI acceptance. These tests establish the intended compiled prompt instructions; they do not claim the unchanged rejected sample was corrected or that the next AI output will necessarily meet teaching quality. Assessment still receives edited content/frozen requirements under the existing layout and can change only its existing permitted fields. No running process/config, frontend, gates or original product artifacts were modified. No Git metadata/commits or subagents were created.
