# Round 1 review response

All three requested fixes are implemented and ready for re-review.

1. **Mutable ledger read/write visibility**: reproduced the exact missing path and in-flight replacement with worker-wide test diagnostics; added process-shared path-keyed coordination for run.json only. Deterministic regression pauses a replacement during the missing-target interval and proves an independent library store reader waits for completion. No retry, checksum relaxation or full-detail validation removal.
2. **Publication fault isolation**: added `WorkbenchPublicationsResult {publications, issues:string[]}`. Healthy receipts remain in the response despite malformed unrelated JSON or a corrupt own-flow sibling receipt. Issues are explicit; corrupt receipts cannot create links or origins. Updated route and tests accordingly.
3. **Complete formal target trust**: complete four-field imported payload hash now matches the reserved outputHash, including manifest teachingSummary/coveredGoals. Exposed only `WorkbenchCandidatePublisher.readPublished(receipt)` as a read-only wrapper around existing verification. Library calls that method to reuse full provenance/original context/source/mapping and plan/ref/job/input integrity checks. It never calls resume, recovery, publishing, writes or AI. Started formal learning sessions remain valid and preserve available origins.

Red evidence: `round1-red.log` (deterministic ledger regression and response contract), `round1-red-target.log` (altered complete payload falsely available).

Green evidence: `round1-green.log` (48/48 tests across five targeted files under normal concurrent workers), `round1-final-focused.log` (17/17 with strengthened healthy sibling and later learning assertions), `round1-tsc.log` (server TypeScript clean).

Changed files are enumerated in `changed-files.txt` (12 files), including the publisher’s small read-only method. `round1-before/`, `round1-after/` and `round1.diff` capture the exact review delta. Full implementation report: `task-1-report.md`.

All original failed combination/diagnostic logs are retained. The native Windows replacement behavior remains unexplained; the implemented guard is specifically justified by observed local in-flight replacement evidence and is limited to a single process. Temporary C diagnostic files were removed.
