# Read-only proposal: mechanical knowledge-point tag encoding

Conclusion: the current `knowledgePointIds` field can be converted mechanically for future normal adaptive flows. It is an opaque tag array, not a semantic-registry foreign key. The conversion must remain field-scoped, reversible, audited and fail closed. No product file or existing flow was modified for this investigation.

## Current evidence and consumer chain

Actual source root: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`.

- `src/shared/version-contracts.ts:98`: QuestionCommon uses `z.array(stableIdSchema).max(100)`. Each string must be 1–128 characters and match `^[A-Za-z0-9][A-Za-z0-9._:-]*$`. There is no knowledge-point definition or registry in the question schema.
- `src/modules/review/review-schema.ts:38`: explicitly states “仅作标签，不驱动调度”. Review items copy these strings using the same stable-ID schema. The review-track design in `docs/superpowers/specs/2026-09-15-review-track-design.md` states the same contract.
- `src/shared/question-judging.ts:51`: sanitization copies the tags unchanged. `judgeAnswer` operates on choice IDs or accepted answers, not tags.
- `src/modules/review/item-creation.ts:130,224`: tags are copied from the resolved source question into review items. Source resolution uses the source snapshot plus question ID; knowledge-point IDs do not select a source, join a registry, or drive scheduling.
- `src/web/api/learning-client.ts:71` and `review-client.ts:28`: typed tag arrays are carried in views, with no tag lookup/renderer or external-key use found.
- `src/modules/generation/version-generator.ts:93,108,123`: the offline version generator synthesizes local tags such as `${id}-core`/`${id}-scope`, further confirming local opaque metadata.
- A repository-wide source search for `knowledgePointIds`, `knowledgePointId`, and `knowledgePoints` found only these schema, copy, API and generator uses (excluding declarative prompt JSON). Binding consistency checks in `version-contracts.ts` use `questionId` and `anchorBlockId`, not knowledge-point IDs. No external registry/reference field was found.

In `flow-ff13af35-8add-435a-b8a7-4e3fe63fc03a`, the current normalizer returns the editor payload unchanged with no normalization events. The final gate reports exactly four ASCII-ID failures, one at `questions[i].knowledgePointIds[0]`, for:

| Question | Original tag | UTF-8 hex encoded candidate |
| --- | --- | --- |
| 0 | 计算器基本操作 | `kp-utf8-e8aea1e7ae97e599a8e59fbae69cace6938de4bd9c` |
| 1 | 现值与终值含义及单位 | `kp-utf8-e78eb0e580bce4b88ee7bb88e580bce590abe4b989e58f8ae58d95e4bd8d` |
| 2, 3 | 双向一期代入 | `kp-utf8-e58f8ce59091e4b880e69c9fe4bba3e585a5` |

All raw/decoded/normalized/gate records remain untouched. The original sample independently fails teaching review because it still claims the rate comparison only holds in a positive-rate range. Converting tags cannot repair that claim and cannot justify teaching acceptance or publication.

## Smallest safe algorithm

Apply only inside `normalizeActivityOutput`, after the final editor or conserved assessment output and before existing schema/quality validation. Both normal AI generation and workbench flow processing already converge on this function. Do not normalize draft diagnostics, question IDs, binding IDs, choice IDs, covered-goal strings, lesson text or answers.

1. First inspect all question tag arrays and collect every currently legal ID in a payload-scoped owner map. Do not add missing arrays or values, coerce values, trim labels, remove duplicates, reorder, translate, infer topics, or normalize Unicode equivalence. Missing/wrong-type fields and oversized arrays remain invalid; invalid tag input should fail with a path-specific diagnostic rather than be repaired.
2. An existing valid ASCII ID of length 1–128 passes through byte-for-byte.
3. A nonempty, non-whitespace string of original length at most 128 with well-formed Unicode may be encoded as `kp-utf8-` plus lowercase hexadecimal UTF-8 bytes. Verify UTF-8 round-trip equality to reject unpaired UTF-16 surrogates, which would otherwise become replacement bytes and create collisions. This is encoding, not semantic conversion.
4. Reject when the encoded ID exceeds 128 characters. With the eight-character prefix, hex allows at most 60 UTF-8 bytes (up to 20 ordinary three-byte Chinese characters). Do not truncate, hash, abbreviate, or invent a fallback. A base64url encoding could increase capacity later, but hex is the smallest easy-to-audit proposal and handles the actual evidence.
5. Before accepting each encoded ID, reject if the owner map already maps that ID to a *different* original string. This detects both distinct-source collisions and collisions with unchanged legal IDs anywhere in the payload, irrespective of question order. Exact repeated original strings must receive the same ID across all questions. Keep array order and multiplicity.
6. Emit one bounded normalization event per changed array element with exact path/from/to. Build a new payload only after successful validation, leaving the original intact; any failure must prevent candidate compilation. Re-normalization is idempotent because outputs are legal IDs.
7. Run the existing schema and deterministic gate unchanged. A successful structural gate still carries `semantic: not-run` without an actual semantic review.

UTF-8 plus hex is injective and reversible for the admitted well-formed input strings. It uses no registry, random state, AI, knowledge interpretation or topic-specific table. The same original string always encodes identically, including across future activities.

**Collision qualification:** preserving *all* legal IDs while mapping invalid strings into the same legal-ID domain cannot be globally injective without reserving a namespace or rejecting collisions. A legitimate existing ID can equal an encoded output. The `kp-utf8-` prefix alone does not prove disjointness. The payload-wide pre-scan and rejection above are mandatory. Current consumers neither aggregate mastery nor resolve tags across activities, so payload scope matches today's contract. If future code gives these tags global registry identity, add a reserved namespace or read-only global collision check before enabling that use. Do not silently migrate historical legal IDs. Only decode an ID known by its normalization audit to have been generated by this codec; a prefix alone cannot distinguish arbitrary original legal IDs.

## Required audit integration

This is more than one normalizer edit:

- `src/modules/adaptive/adaptive-generator.ts:37` currently defines `AdaptiveNormalizationChange` only as `{path, from:"missing", to:false}`. Add a narrowly typed union for tag-encoding events, preserving the old missing-flag event shape.
- `src/modules/adaptive/adaptive-store.ts:286–289` currently allows only `questions[n].aiEnhanceFeedback` missing→false changes, caps events at 500, requires already preserved raw text, and records `adaptive-short-answer-no-ai-default-v1`. Extend the allowlist to precise tag-element paths and independently verify from/to by this codec; do not accept arbitrary string edits. Version the new codec/rules while keeping old audit records readable. Preserve raw-first, immutable `wx` diagnostics and failure propagation. Retaining the existing 500-event bound with explicit failure is a conservative minimal option; any changed capacity needs an explicit bounded design because schemas permit up to 500×100 tag entries.
- `src/modules/prompts/prompt-flow-executor.ts:94` already records `normalized.changes` in the existing normalization step; `FlowStepDetail.normalization` is `unknown[]`, so no new flow operation or AI call is required. Preserve hashes over the raw editor output and independently over the normalized payload.

Recommended implementation tests: converter unit boundaries and collision ordering, unchanged legal IDs and all non-tag fields, repeat/idempotence, normal generation and workbench final gate through the shared function, assessment conservation *before* encoding, storage allowlist rejecting forged edits, old audit compatibility, and audit-write failure preventing compilation.

## Executed diagnostic proof

`mechanical-kp-proof.mts` is a diagnostic-only prototype under D progress. It imports the actual C normalizer, question schema and deterministic quality gate, reads the original harvested step, creates only an in-memory copy and writes only new D proof files.

`mechanical-kp-proof.json` and `mechanical-kp-proof.log` show:

- The current normalizer makes zero changes and original schema failures are precisely the four knowledge-point tag paths.
- Mechanical encoding yields four tag-only events, three distinct IDs, and identical IDs for the repeated tag.
- Every question passes the existing schema afterward, and the unmodified deterministic activity gate changes from `SCHEMA_FAILED` to `ok:true, semantic:not-run`.
- Removing only the tag arrays from original/prototype payloads produces deeply equal values: activity blocks, bindings, question IDs, prompts, choices, correct answers, feedback, coverage and teaching summary are all untouched.
- Idempotence, cross-question repeated labels and unchanged legal ASCII IDs pass.
- Empty/whitespace/non-string values, unpaired surrogate, overlength original string, overlength encoding, unchanged-legal-prefix collision, and array overlength all reject (eight checked failure cases).

Command used Node with the actual app's linked `tsx` loader through a `file:///C:/.../node_modules/tsx/dist/loader.mjs` URL. The initial CLI invocation used a Windows absolute loader path and failed with `ERR_UNSUPPORTED_ESM_URL_SCHEME` before any imports; its log is preserved as `mechanical-kp-proof-loader-error.log`. Re-running with the proper file URL exited 0. No service, runtime, source file or old flow record was written.

This proposal is ready for independent review; implementation and future real-flow acceptance are not yet performed.
