# AdaptiveStore positive path index

Scope gate: review_final approved scope/design/plan in collaboration message on 2026-10-08, with the boundaries below. Implementation requires a subsequent independent code gate.

Evidence: locateRun, readSession and readJob each enumerate four directory levels through runDirs; listJobs repeats that discovery per job. Earlier isolated instrumentation reported 3397 readdir calls, cumulative 1600 ms. This is evidence of repeated work, not proof that storage alone explains all HTTP timeouts.

Design: three instance-local positive ID-to-run-directory maps for run, session and job. Register only after complete relevant record validation or successful atomic publication. Read the current JSON every time and preserve schema, requested ID, identity, session attempt identity, activity SHA, frozen-input hash, recovery and immutable write checks. A run/session target missing or corrupted fails closed. A missing job file invalidates only its positive path and performs the original scan. Never cache misses or JSON payloads. A second instance can publish previously unknown IDs and mutate existing payloads; the first instance must observe those changes.

Warm targeted reads no longer audit unrelated run records encountered by the old full scan; listRuns retains its complete scan/audit. Directory removal remains a recovery failure for a known run/session. No persisted/global index, dependency, public schema, prompt or timeout changes.

Plan: write failing real-filesystem test counting directory enumerations for warmed run/session/job and listJobs; add freshness/discovery and fail-closed identity/JSON/missing-run/session-attempt/job-immutable scenarios. Run RED before production edit. Implement only the store and new test file, then focused store/recovery/HTTP regressions and typecheck/diff checks. Root coordinates the final full suite and commit. Do not stage other actors' changes.
