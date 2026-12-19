# SDD ledger — plan: docs/superpowers/plans/2026-10-11-workbench-learning-preview-plan.md

## Environment and decisions

- Product source is the existing isolated C worktree; no Git metadata. Preserve source snapshots/test reports in this folder instead of creating fictitious commits or deleting evidence.
- User authorized continuous execution after independent design and plan reviews. No repeated human approval gate.
- Design reviewed by review_path_adapter: initial two blockers (visibility and concurrent reservation) corrected; final PASS.
- Plan reviewed by review_path_adapter: PASS, no new blockers. Implementation started.
- Existing isolation confirmed with list_artifacts: attached adaptive-activity C worktree; reuse it.

## Preflight interface scan

| Tasks | Shared boundary | Result |
|---|---|---|
| 1 → 2 | shared DTO; candidate/source/publish API; optional flow sourceRef | Backend defines actual DTO first; frontend consumes it without server file edits. |
| 1 → 3 | startup recovery and publish/import | Acceptance uses server API only, does not handwrite formal packages. |
| 2 → 3 | preview route and source UI | Acceptance browser uses real pages and checks effects. |
| 1 | own tests against persistence protocol | staging isolates partial courses, reservation allocated before target lock, adaptive promote before syllabus visibility; tests require concurrency and interruption. |
| 2 | own tests against interaction behavior | pure renderer refactor preserves formal mutation wrapper; preview local answer state reset by output identity. |
| 3 | real results vs validation | actual AI output required, retained failures cannot be substituted with handwritten samples. |

## Task state

- Task 1: initial implementation 17 tests + 7 flow regressions PASS; independent review found two Important issues, fix round 1 complete and independently PASS: unknown post-commit HTTP errors preserve request key; recovery verifies full frozen content and formal hash chain. Candidate tests 23 / 23 PASS; combined targeted tests 26 / 26 PASS.
- Task 2: complete, independent frontend review PASS; scoped fix review PASS (10 tests independently run). Added contract goal display and dedicated publish-intent recovery on refresh. Ordinary preview reads/attempts do not write storage.
- Task 3: complete. First real flow retained timeout; same browser one-sentence brief rerun flow-d06a3e11-de9f-4fdb-beb7-ddf7469418de succeeded (4 actual calls, 352.094 seconds). Preview wrong/right/reset and course route verified. UI explicitly published isolated course wce0997457ad5d66cf; formal overview and v1 directly show real imported first activity at 0/5 completed. Independent final data review PASS, formal sanitized API verified, 56 original files unchanged; 18 added files belong only to new course. See acceptance-report.md and acceptance-review.md.

## Root verification before review fixes

- Root frontend selected regression: 107 / 107 PASS.
- Root frontend and server TypeScript: exit 0.
- Root Vite build: exit 0, 163 modules, existing single-bundle size warning.
- Full backend prompts/adaptive suite passed; JSON retained. Review fixes still require targeted re-verification.


