# SDD ledger — plan: docs/superpowers/plans/2026-10-08-adaptive-activity-learning-plan.md

## Preflight interface scan

| Tasks | Producer / consumer or local contract | Finding |
|---|---|---|
| 1 | Mode selector, activation hash, stored revision, legacy default | Consistent; retain historical activation replay compatibility |
| 2 | Pending run before provider; frozen inputs; publication ref commit | Consistent; app hook installs only after mode/storage from Task 1 |
| 3 | Intent/Evidence/Attempt/Progress ordering; safe DTO | Consistent; reject wrong revision before writing intent |
| 4 | Completion archive/progress/source union/review | Consistent; archive remains separate from legacy versions namespace |
| 5 | UI reads union/status; recovery and assembled app | Consistent; offline protocol fixtures are not real-quality proof |
| 1 / 2 | AdaptiveStore + revision mode -> activation hooks and jobs | Shared app/syllabus files changed sequentially |
| 1 / 3 | Run/session identity -> pending binding, safe view | Same preallocated IDs; no second run on start |
| 1 / 4 | ContentSource + immutable snapshots -> review resolver/archive | Old records normalize without rewriting |
| 1 / 5 | Selector/DTO schema -> final UI polling and sources | Preserve default legacy behavior |
| 2 / 3 | scheduleNext/status -> durable answer evidence and next task | All committed evidence frozen; failed retry reuses input |
| 2 / 4 | scheduleBootstrap -> next Version pending | No speculative later Activity body |
| 2 / 5 | Job reconciliation + app deps -> runtime startup recovery | Locks internal vs Locked variants must avoid recursion |
| 3 / 4 | Attempt intents + actual refs -> completion intent/archive | Finishing blocks further answers before downstream effects |
| 3 / 5 | Safe adaptive view/continue API -> actual page/client | Snapshot ID sent explicitly; GET never generates |
| 4 / 5 | Source resolver/mixed markers -> review UI/startup | Every old/new source handled by shared resolver |

No preflight changes mandated; independent plan review pending. Baseline 573 passed / 5 skipped. Base product HEAD 7ce5aea0; approved spec commit de66bd2b.
Plan review: review_plan fixed two blockers and approved; Task 1 dispatch pending.
Task 1: complete (commits b4ebb7b3..52fe021f, review clean). Minor deferred: expand adaptive-store/adaptive-contracts dense formatting during final review. Resource-contention test noise resolved by isolated and maxWorkers=4 passes. Task 2 base 52fe021f.
Task 2: review requires fixes (base44695265..4f4d5914). Round1 dispatched to implement_task2: persist explicit-retry recovery-required; preflight queued input/run before provider; add actual prompt evidence assertion. Full suite613/5skip; typecheck passed before fixes.
Task 2: fix round1/5 (2 Important addressed,0 open; commits4f4d5914..b1d04903). Task 2: complete (commits44695265..b1d04903, review clean).30focused+typecheck pass after fix. Task 3 baseb1d04903.

Task 3: submitted f2ef319d (base b1d04903), 665 passed/5 skipped and both typechecks; independent review_task3 running. No real provider calls.

Task 3: complete (commits b1d04903..f2ef319d, review clean). Spec and quality approved, no open findings. Task 4 base f2ef319d.

Task 4: submitted 1075baad (base f2ef319d), full690/5skip before final sourceKey fix; focused63 and both typechecks afterward. Independent review pending; real AI calls0.

Task 4: review needs fixes, round1 dispatched. Important: completion and planContext read mutable current contract; implement frozen contractRevisionId historical resolver shared by generation/completion and missing/corrupt fail-closed tests. Fix base1075baad; Task5 startup/client deferred as planned.

Task 4: fix round1/5 (1 addressed,0 open; commits1075baad..df3e078e). Historical frozen-contract lookup and pointer/manifest identity guard approved;74focused+both typechecks. Task 4: complete (commitsf2ef319d..df3e078e, review clean). Task 5 base df3e078e.

Task 5: submitted ae909616 (base df3e078e). Full713/5skip; V2branches2/2 after test correction; finaltypecheck/build/diffcheck pass; actual desktop/390 HTTP flow and review screenshots recorded.0 realAI. Independent task review pending.

Task 5: review needs fixes; round1 dispatched, baseae909616. Important: archive reread without browser cache must GET bound server session, not rejected start. Confirmed verification gap: actual restart must assert legacy session/review reads and original bytes; include targeted acceptance regression. Cross-revision cache scenario unreachable due SYLLABUS_LOCKED guard.

Task 5: fix round1/5 (2 addressed,0 open; commitsae909616..0357f923): no-cache archive read+legacy restart evidence approved;48focused/type/build. Task 5: complete (commitsdf3e078e..0357f923, review clean). Whole-branch review pending; branchbase7ce5aea0.

Final verification on0357f923: pnpm test -- --maxWorkers=4,95files passed/1skip,714tests passed/5skip,30.16s exit0. Whole-branch reviewer review_final running; realAI0.

Controller fresh browser acceptance on0357f923: Browser skill rootiab2 newtab4416 archivedv1 renders3/3 completed and three expand controls; expanded second Activity original table/formula/read completion; screenshot saved writable visualizations/adaptive-final-archive.png and tab marked deliverable. No oldfile resources touched, no provider calls. Header wording学习中 despitearchive noted to finalreview forMinor triage.

Final review: With fixes,3Important/0Critical. Unified fix_final dispatched on base0357f923: completion pending UI compensation; immutable question semantics in frozen generation evidence; feasible/strict/reserved load budget. Include Minor ended archive polling and header state; dense formatting non-blocking. ONE final fix wave then scoped re-review.
Ruling: Real provider teaching quality/semantic/network evaluation remains separate sampling — approved scope and0realcalls — cost if wrong: offline protocol acceptance alone cannot establish teaching quality.
Ruling: Keep accessible LaTeX text fallback rather than add TeX rendering — approved no-dependency presentation scope — cost if wrong: mathematical presentation may still differ from original HTML.
Ruling: Keep single default learner/fixed route/single-process assumptions for this stage — explicit MVP scope — cost if wrong: multi-user or dynamic-route use needs additional architecture work.
Ruling: Do not add a generic counter for unregistered domain metrics in this fix wave — final review verified existing deterministically countable metrics — cost if wrong: undeclared domain quantities require separate supported counters/evaluation.
Ruling: Recovery acceptance covers the specified intent/publication/storage boundaries, not arbitrary full-runtime corruption isolation — approved fault model — cost if wrong: failures outside these boundaries can require further manual recovery design.

Final unified fix submitted02845e26 (base0357f923),3Important+2behaviorMinors fixed. Full736/5skip,96files/1skip,32.36s;type/build/diffcheck pass;fresh4417HTTP/desktop390parentvisual pass. Permanent reports migrated;trackedSDDfiles0. Scoped final rereview running; formattingMinor deferred nonblocking.

## Final scoped rereview and controller ruling
02845e26 scoped review found two Important regressions: empty pending plans stop GET polling; restart validation double counts published future slots against reserved budget. fix_final is repairing only these paths and adding regression tests before another scoped review.
Ruling 6: Continue the smallest necessary repair beyond the skill's single final fix wave because the user explicitly authorized autonomous work until acceptance, and these regressions block acceptance. Cost: one additional focused repair/review round; no expansion of product scope or real provider calls.
Regression fix submitted3b994ffe,58focused,740full/5skip,96files/1skip,33.72s,type/build/diffcheck pass. Latest4418 actual HTTP archive and parentdesktop390visual pass. Two-regression scoped rereview pending.

Final scoped rereview approved on3b994ffe: both empty-plan polling and bounded-budget restart ADDRESSED; no Critical/Important or direct new regressions. Task1 dense formatting deferred nonblocking. User-requested spec review -> plan review -> implementation and final review sequence complete. Acceptance uses explicit fake/null seams, real AI0; branch retained for acceptance, no master merge/push.
