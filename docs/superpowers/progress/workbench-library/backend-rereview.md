# Independent backend Round 1 re-review — PASS

Reviewed actual C source, Round 1 diff/report, the original blockers and new deterministic concurrency test. No product edits, external AI calls, live restarts or agent delegation were performed. Independent diagnostics use the offline fixture and isolated temporary runtimes.

## Original blockers resolved

1. `publications()` now returns `{publications,issues}`. Corrupt unattributable or own-flow sibling receipts are omitted from validated publications and reported explicitly, while healthy completed records remain available. API routes preserve this additive response shape. Independent replay confirms an unrelated malformed receipt yields a successful response containing the healthy available course plus an issue, rather than global409. The regression suite includes corrupt own-flow sibling and multiple/pending/missing publication cases.

2. `target()` hashes the complete actual `{activity,questions,coveredGoals,teachingSummary}` against the reserved outputHash. It also calls `publisher.readPublished()` to verify complete immutable Contract/syllabus/plan/snapshot/ref/job/input and saved provenance against the original receipt. This public wrapper calls verification only: it does not resume, publish, recover, write or call a generator. Independent replay of a schema-valid different teachingSummary now yields availability unknown and origin null. Full sidecar context/source/mapping and plan/input integrity are checked by the reused verifier. The verifier retains `allowProgress=true` for existing publications, so session starts, completed work and later activity refs are not rejected simply because learners continued studying; first imported immutable data remains verified.

## Observed ledger race fix

`withLedger()` uses a module-level map keyed by resolved absolute file path, case-normalized on Windows, so separate PromptFlowStore instances in the same process share the run.json queue. Both compact reads and atomic ledger writes enter this queue. Rejected operations release the tail; completed tails are deleted only if still current, preventing an older operation from deleting a later queued operation. Unrelated paths remain independent. Immutable execution snapshots are not rewritten, and full detail/raw checks remain intact.

The deterministic test pauses replacement with the previous target missing, starts a compact read from an independent store instance, verifies the read remains pending, releases the write, then reads the new verified revision. This specifically exercises the observed local mutable replacement gap. No read retry, swallowed checksum failure or weaker validation was introduced. Scope is explicitly one process and the normalized path; it does not claim an OS-wide or cross-process filesystem guarantee.

## Independent verification

- Library and progressive-checkpoint focused suite: **17/17 PASS**, including the visibility-gap barrier regression.
- Server TypeScript no-emit check: **PASS**.
- Independent blocker replay: altered payload unavailable/no trusted origin; unrelated corrupt receipt preserves healthy publication and explicit issue. Five offline fixture calls only.
- Original publisher/flow checksum/invariant regression run is recorded in `backend-rereview-regression.log`.

Evidence: `backend-rereview-focused.log`, `backend-rereview-tsc.log`, `backend-rereview-diagnostic.mts`, `backend-rereview-diagnostic.json`, `backend-rereview-regression.log`.

No remaining blocking findings in Task 1. Frontend integration of `issues`, prompt migration, actual canvas measurement and real AI teaching-quality acceptance remain root tasks, and are not implied by this backend PASS.
