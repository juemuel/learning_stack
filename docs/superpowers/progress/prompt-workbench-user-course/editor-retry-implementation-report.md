# Editor retry preparation

ALL SOURCE STOP. Baseline HEAD e258047c6fcd0c209e33048614dc77bc1d200ff9. Only PromptFlowRunPanel.tsx and the new prompt-flow-editor-retry.test.tsx changed.

Terminal adaptive records with an actually executed editor expose “从本次教学编辑继续试跑”. This prepares input with one GET; it never POSTs or executes AI. It verifies flowId, stepId, record.stepId, editor member/type and executed state, plus the originalRequest/draft envelope. Null, incomplete, invalid JSON request or wrong identity responses leave settings unchanged. Draft checking concerns input shape, not teaching-quality approval.

The complete actual input is formatted into the existing custom/activity-editor start, with advanced JSON folded. Source flow identity and the downstream-only scope are explicit. Actual originalRequest remains untouched; the current working prompt/transfer is frozen by the subsequent ordinary explicit run and applies to executed downstream nodes, including conditional assessment. Preceding stages remain inherited input, not new calls. Old run identity and failure stay intact.

Ruling accepted by parent: preparation success closes extra handwritten seedHistory overrides and adopts the source continuationMode, preserving historyText for later edits. Failure changes neither. The source label is bound to the exact prepared context/source/start/mode and absence of extra history override, disappearing when users change those settings.

AbortController cleanup plus generation, mounted, current flow, form signature and submission-generation guards prevent obsolete GET success/error from replacing new state. Existing shared action lock serializes preparation against new execution; unknown/submitting/read-interrupted records cannot prepare. The existing POST/key/URL/working controllers remain intact.

Evidence: retry-red.txt records 14 behavioral failures and 4 pre-existing restriction passes. retry-executed-record-red.txt proves the added same-identity seeded-response rejection. Final retry-green.txt: 5 affected files, 109 passed, exit 0. retry-typecheck.txt, retry-diffcheck.txt and retry-new-whitespace.txt exit 0. An initial test-only type mismatch is preserved in retry-typecheck-test-types.txt and corrected using the real unknown-input DTO type.

retry-build.txt: production Vite build exit 0 exclusively into web-retry, current JS index-COcXJG8d.js, unchanged CSS index-BbWzxk9X.css. Vite reports its advisory 500 kB chunk warning (502.90 kB JS / 148.45 kB gzip); it is not suppressed. No live dist/service/backend/shared contract/dependency/prompt/config changes, AI calls or commits.

React check: stable hooks; local derived provenance; primitive signature dependencies; abort cleanup and stale response guards; no duplicated execution controller or new fetch poller. Parent owns independent source review, safe publication, browser acceptance and real round-3-repair evidence. Final source/assets/check hashes: editor-retry-final-source-hashes.json.
