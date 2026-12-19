# Independent backend review — FAIL pending two fixes

Reviewed actual C application Task 1 files, task brief, approved design/plan, focused tests, migration script and before/after snapshots. No product files edited; no external AI or network requests. Diagnostic uses the existing offline fixture and fresh isolated temporary runtime only.

## Blocking findings

### 1. Unattributable corrupt receipt breaks every healthy publication detail lookup

`workbench-library-service.ts`, `publications()` rejects if any publication-scan issue has `flowId:null`. A malformed JSON receipt cannot be attributed to a flow, so adding one unrelated malformed receipt makes all `/flows/:flowId/publications` lookups return 409. The healthy publication remains visible and available in `list()`, but a refreshed course preview cannot retrieve its persistent formal link.

Reproduced: publish a healthy fixture course, create `candidates/reservations/fff…fff.json` containing `{bad`, then read its flow publications. Result: `{status:409,code:RECOVERY_REQUIRED}`, while list still contains that healthy publication. This violates fault isolation and refresh recovery.

Required fix: preserve and return validated healthy publications, with explicit diagnostic issues separately (an optional additive `issues` response field is backward-compatible). Never turn a corrupt receipt into a valid course link. Unattributable corruption must not suppress unrelated validated records; attributable corruption should likewise preserve valid sibling publications when a flow has multiple receipts. Add HTTP/detail tests, rather than testing only list isolation.

### 2. Available/trusted origin can be returned for formal payload different from frozen publication

`target()` checks independent content/question file hashes and partial metadata/provenance identities. It does not compare the complete formal `GeneratedActivity` payload with the receipt's frozen candidate/outputHash. `teachingSummary` and `coveredGoals` live in the activity manifest; neither participates in the two checked content-file hashes.

Reproduced: replace only formal manifest `teachingSummary` with a different schema-valid text. `publications()` still reports `availability:'available'`, and `origin()` still returns a trusted originating flow. The publication's outputHash describes different immutable output.

Required fix: compare the actual `{activity,questions,coveredGoals,teachingSummary}` against the reserved outputHash/full frozen payload before offering availability/origin. Also compare original plan/ref/snapshot identity and full saved provenance mapping/source/context hashes to the receipt, rather than accepting partial matching fields; allow legitimate mutable session progress and later activities. Add valid-but-different metadata/content tests including content rehashed to a valid file manifest, and a mismatched provenance mapping. This is integrity checking of immutable imported artifacts, not a new teaching-quality gate.

## Passing review observations

- Compact summary validates ledger checksum, identity/execution/prompt/transfer hashes, basic typed summary values and actual call count. It does not load step/raw artifacts; detailed reads retain the previous full validation.
- Pagination has default30/max100, stable time+flow-ID order, null timestamps and strict filter-bound base64url cursors. Search/status filter the complete scanned set before slicing.
- DTOs exclude reservation keys, raw responses, full candidate and original request. Internal course URL is checked against the published course ID. Pending and multiple publications remain separate; missing formal files prevent a trusted origin.
- GET operations have no AI, publisher recovery or formal-state writes.
- Checkpoint guidance defaults 3–4 only for ordinary new teaching activities, preserves contract/empty allowed formats/cumulative remaining budget, and leaves old frozen bundles valid. Protected assessment schema is unchanged; assessment explicitly preserves quantity/IDs/order/bindings and cannot add questions. Migration helper is pure and idempotent, preserving unrelated text/schema/layout.
- Root migration script uses initial active CAS and separate original draft baseline. It deliberately stops before mutation for mixed baseProfile drafts; that is safe fail-closed behavior. Its current script imports an absolute Windows module path as `C:/…`; the diagnostic needed `file:///C:/…` under this Node/tsx invocation. Root should validate execution loading before making migration calls (no live migration was run in this review).

## Verification evidence

- Focused library/checkpoint run: 14 passed, 1 failed with the already documented transient `FLOW_NOT_FOUND` inside fixture `full → waitForFlow`, before publication. The exact failed source-summary case independently reran PASS (1 passed/9 skipped). Do not claim that intermittent issue fixed or proven to be Windows rename atomicity.
- Server TypeScript check PASS.
- `backend-review-diagnostic.json` contains successful reproduction of both blocking behaviors and the original healthy course origin. Five offline fixture calls only, with no live course changes.
- Logs: `backend-review-focused.log`, `backend-review-flake-single.log`, `backend-review-tsc.log`.

Re-review after the two fixes is required. Existing transient filesystem observation is documented separately and is not the reason for this FAIL.
