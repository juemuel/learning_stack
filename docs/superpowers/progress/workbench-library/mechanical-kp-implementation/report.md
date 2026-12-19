# Mechanical knowledge-point tag implementation

Status: reviewed plan implemented and targeted verification passed; ready for independent code review. Deployment and new real-model teaching acceptance remain pending with the parent task.

## Change and boundary

Design: `../mechanical-kp-design.md` and its independent PASS review. Plan: `../mechanical-kp-plan.md` and independent `../mechanical-kp-plan-review.md` PASS.

The current opaque question tag array can contain human-readable labels from model output, but its stable-ID schema requires ASCII. Previously those labels survived final normalization unchanged and caused a whole activity schema failure. The shared final normalizer now losslessly encodes only invalid, nonempty, well-formed tag strings as `kp-utf8-` plus canonical lowercase hexadecimal UTF-8. Legal IDs remain byte-for-byte unchanged. No knowledge/translation/registry inference occurs.

Exact source files (actual root `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`):

- New `src/modules/adaptive/knowledge-point-tag-codec.ts`: pure reversible codec; rejects empty/whitespace-only/non-string, malformed Unicode, original length above 128 and encoded length above 128. Hex payload capacity is 60 UTF-8 bytes. It never trims a stored label, composes Unicode, truncates, hashes or coerces input.
- `src/modules/adaptive/ai-adaptive-generator.ts`: shared two-phase final normalization. First prevalidate all tag arrays and reserve every legal ID across the entire payload. Then encode and reject collisions with a different original string, regardless of question order. Repeated labels use identical IDs, preserving order and multiplicity. Original input and every non-tag field remain untouched; legal-only inputs retain their original payload. Existing omitted short-answer `aiEnhanceFeedback:false` behavior remains. A combined ceiling of 500 events includes both old flags and new tags; the 501st fails with its exact path and returns no partial candidate.
- `src/modules/adaptive/adaptive-generator.ts`: narrow audit union adds string-to-string events alongside the existing missing-to-false event.
- `src/modules/adaptive/adaptive-store.ts`: strict audit allowlist accepts only canonical bounded tag-element paths with exact codec-recomputed from/to and rejects same-value, forged or additional-field events. Question indexes are below 500 and tag indexes below 100. The combined audit count remains at most 500. Tag-bearing audits use `adaptive-mechanical-metadata-v2`; legacy flag-only audits retain `adaptive-short-answer-no-ai-default-v1`. Original raw-first and immutable `wx` storage are preserved; failed audit writes propagate and prevent candidate return.
- New `tests/adaptive/mechanical-knowledge-point-normalization.test.ts`.
- New `tests/prompts/mechanical-knowledge-point-flow.test.ts`.

No default prompt, shared schema, gate, scoring answer, question/binding identity, activity body, coverage or teaching summary changed. No new flow node or AI call was added. Existing workbench `activity-normalize` and production AI generation use the same function; assessment conservation still executes before encoding. No runtime/configuration, frontend, service, browser, published record, existing run or AI output was changed. Test gateways are deterministic local fixtures only.

## Verification evidence

Tests were added and executed before product implementation.

- `red.log`: **23 failed / 15 passed, 38 total**, 2 files, 2.36 s. Missing conversion/rejection/count/audit behaviors and failed workbench final gates demonstrate the gap. Existing forged-event rejections that already worked pass before implementation.
- `green-initial.log`: **38/38 passed**, the two new files, 1.90 s.
- `green.log`: **206/206 passed**, 10 files, 13.75 s. Includes the two new files and existing adaptive normalization, assessment review, store, generation, workbench invariants, faults, review fixes and service tests.
- `server-tsc.log`: `tsc -p tsconfig.server.json --noEmit` exited 0 with no diagnostics.

The new tests cover exact literal encoding, repeated tags across questions, distinct Unicode representations, unchanged legal IDs and other fields, original-input immutability, idempotence, collision order independence, missing/wrong/overlength arrays, invalid/overlength input and encoding, the exact 60-byte encoding boundary, 500 combined flag/tag events and atomic rejection of the 501st. Store tests cover malformed paths/bounds, forged legal `to`, wrong `from`, malformed Unicode, extra fields, missing raw, new/legacy audit versions, raw preservation, actual `wx` overwrite rejection, and actual audit write failure blocking production candidate return. Production tests cover normal and symbolic pipelines with untouched raw/editor input and final-only normalization; identity corruption is rejected before normalization. Workbench tests exercise both five-call and six-call fixtures through the actual shared normalizer and unchanged deterministic gate, preserving raw and normalization events with semantic status `not-run`.

Commands used `D:/Dev/runtimes/node/current/node.exe` with the actual C app's linked Vitest and TypeScript modules. The regression command was:

```text
vitest run tests/adaptive/mechanical-knowledge-point-normalization.test.ts tests/adaptive/adaptive-normalization.test.ts tests/adaptive/adaptive-assessment-review.test.ts tests/adaptive/adaptive-store.test.ts tests/adaptive/adaptive-generation.test.ts tests/prompts/mechanical-knowledge-point-flow.test.ts tests/prompts/prompt-flow-invariants.test.ts tests/prompts/prompt-flow-faults.test.ts tests/prompts/prompt-flow-review-fixes.test.ts tests/prompts/prompt-flow-service.test.ts
```

These are targeted implementation/consumer regressions, not a claim that the entire repository suite was run. No failures were observed in the final targeted run.

## Snapshots and remaining limits

`changed-files.txt` lists the six exact source paths. `before/` and `after/` contain full source snapshots; `snapshot-manifest.json` records whether each file existed before, hashes and staged-to-actual equality. The codec and two new tests did not exist before. `changes.diff` is the full `git diff --no-index` delta (expected exit 1 for differences). `manifest.json`, `sync.mjs` and `implement.mjs` retain the explicit procedure. No previous evidence was overwritten and no Git metadata/commit was created.

Collision guarantees remain scoped to this current opaque-label payload contract: valid legal IDs can theoretically equal encoded outputs, which must fail closed within a payload. There is no global registry identity or mastery aggregation using the tags today. If a future registry is added, reserve the codec namespace or extend read-only collision checks before adopting that new semantic role. Decode only tags known from their audit to be codec outputs, not arbitrary IDs sharing the prefix.

The old `ff13af35` candidate remains unchanged and teaching-failed; encoding never corrects its unsupported positive-rate boundary claim. Structural normalization is not teaching acceptance. Parent-owned independent review, precise idle deployment and new real-source flow acceptance remain outstanding. No running service restart or real AI request occurred during this implementation.
