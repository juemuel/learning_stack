# Task 5 report — actual pages, unified recovery, E2E

## Scope and interfaces

Completed Task 5 on codex/adaptive-activity-learning in its authorized managed worktree. No new dependency, real AI request, .env copy/read, legacy data write, root checkout edit or independent demo was used.

Added recoverAdaptiveRuntime and wired app startup after legacy generation and after shared adaptive learning construction. All Attempt intents replay before all completion intents; publication/job/bootstrap recovery and lock-free scheduling compensation follow; mixed review marker recovery runs last. Lock-held primitives use Locked methods and external generation stays outside the course lock. failed jobs retain explicit retry semantics.

Learning client consumes the legacy/adaptive DTO union; legacy runtimeMode is optional for historical callers. Adaptive actions send activitySnapshotId from activitySources plus an explicit key. A bound adaptive session is cached per course/blueprint, refresh performs GET, and action/payload keys persist until definitive response. Planned slots control navigation and version completion, completed content remains readable, and prior-activity correct bindings do not satisfy a subsequent activity. Polling also handles the brief plan-succeeded/first-body-not-yet-published window found by actual page integration.

Review sourceSnapshotId became optional, mixed source and questionItems were added compatibly, and the actual ReviewSessionPage chooses question by itemId when questionItems exists. CourseDetailPage and SyllabusCoursePage now use adaptive ready/planned counts independently of hasSnapshot:false. Added keyboard-focusable table scrolling, callout/checkpoint groups and accessible LaTeX text fallback (not TeX rendering).

## RED and GREEN evidence

TDD page RED: 2 failures against previous behavior — pending view exposed version completion; a previous activity correct binding satisfied a different activity with reused binding identity. After page integration, both pass. Added refresh regression RED: second mount made two session POSTs; after persisted session binding it passes with one POST and subsequent GET only.

Recovery RED after a valid crash tree: 2 failures — Evidence-before-progress restart returned zero attempts instead of one; archive-before-session left endedAt null instead of the original completion time. Unified fact-first recovery made these pass. Initial invalid fixture runs (table columns instead of headers, activity-end contract rejecting the anchored fixture, invalid intent phase write) were corrected as test harness problems and are not counted as feature RED evidence.

Actual React + HTTP RED: activation could publish the plan before the first body job was visible, leaving an empty learning view without polling. Transitional publication polling fixed the race. The page test timeout was then set to cover its real 1s poll interval; actual HTTP UI route passes.

Commands executed from apps/learning-studio:

- Initial focused RED/GREEN: pnpm test -- tests/web/adaptive-learning-page.test.tsx tests/acceptance/adaptive-activity-learning.test.ts tests/acceptance/adaptive-activity-recovery.test.ts — valid recovery RED 2 failures, final initial focused 3 files / 7 tests passed.
- Expanded fixed recovery boundaries and actual page HTTP: pnpm test -- tests/acceptance/adaptive-activity-recovery.test.ts tests/web/adaptive-http-pages.test.tsx — 2 files / 7 tests passed.
- Final isolated page tests — adaptive-learning-page 3/3 passed; existing ReviewSessionPage itemId collision regression included in full suite.
- pnpm typecheck — exit 0.
- pnpm test -- --maxWorkers=4 — exit 0; 95 passed | 1 skipped files (96), 713 passed | 5 skipped tests (718), start 17:46:44, duration 29.36s. This is the one full-suite run for this task.
- After full-suite inspection, the correct-vs-wrong branch fixture was corrected to run its comparison in actual V2 (complete V1 first, then compare V2). pnpm test -- tests/acceptance/adaptive-activity-learning.test.ts — 1 file / 2 tests passed. No additional full-suite run was performed.
- pnpm build — exit 0; Vite 140 modules, CSS 12.87 kB (gzip 3.15), JS 403.58 kB (gzip 120.01), server tsc passed; offline.
- git diff --check — exit 0; line-ending warnings only.

## HTTP/recovery coverage and limits

Real buildServer listens on ephemeral loopback port with a fresh tmp runtimeRoot; tests use real fetch. Explicit fake contract/outline/ProtocolProvider are deterministic protocol fixtures. versionGenerator and answerJudge are null; adaptive null-provider case remains failed without fallback or automatic retry.

Acceptance covers activation one-plan/one-first-body call counts; GET no generation; all three plan slots before archive; reading no mastery Evidence; actual V2 correct vs incorrect+correct frozen context with unchanged goals; review original questions; next-version bootstrap; unchanged hashes for 48 legacy data files. Restart tests reuse the same runtime tree at first pending-before-job, next pending-before-job, ref-before-success, Evidence-before-progress and archive-before-session. Evidence/archive boundaries emulate their durable partial tree rather than forcibly killing a process; replay preserves keys, identities and original endedAt, and committed references do not cause duplicate external calls.

## Actual browser acceptance

Used browser:control-in-app-browser through its Node tool only, with actual HTTP resource distinct from previously blocked historical file resources. No standalone Playwright or unsafe file rehosting. The documented viewport capability set 390x844 and was reset at the end. Actual compiled app service is kept alive at http://127.0.0.1:4415; course c93645437fcba0fde, disposable tmp runtime, hidden Windows process PID 2008. All real seams are null; 0 real AI calls. New script scripts/adaptive-acceptance-server.ts reproduces this without changing default configuration.

Observed desktop and 390px mode selection/activation, first question incorrect then correct, subsequent balance repair table, read-only completion, last required question, complete-version result and wrong-answer original-question review. Used Space/Enter controls; table region is focusable/scrollable. Desktop client/scroll width 1265/1265; narrow width 375/375, no page horizontal overflow. Viewport reset and tab retained as deliverable.

Saved actual screenshots to tracked docs/superpowers/progress/adaptive-activity-learning/{desktop,mobile,mobile-repair,mobile-review}.png. Mobile review screenshot shows server feedback for the original compound-interest question. The existing review page's answered count updates when proceeding to the summary; the screenshot is the immediate feedback phase.

## Documentation and handoff

ARCHITECTURE.md and README.md describe frozen mode/default legacy, dated 09-03/09-24 mode exceptions, immutable source identities, Evidence retention, action key/continue API, startup order and rendering limitations. User-facing reproduction, routes, failure/restart coverage and quality limits are in docs/superpowers/progress/2026-10-08-adaptive-activity-learning-acceptance.md.

Provider quality is explicitly out of scope: deterministic fake repair text proves context/identity protocol only, not real AI teaching depth. Formula rendering is accessible LaTeX text fallback, not TeX. Commit follows final diff inspection; parent performs independent task and whole-branch reviews.

Final fresh verification after documentation: pnpm typecheck exit 0; pnpm build exit 0 (140 modules, same asset sizes); git diff --check exit 0. No second full-suite run.

## Task 5 review fix round 1 — base ae909616

Important finding reproduced: a fresh tab without sessionStorage entered an already completed adaptive version from CourseDetailPage, ignored the server versions status sessionId/runId, POSTed session start and displayed VERSION_LOCKED. The service guard was correct and remains unchanged.

RED command: pnpm test -- tests/web/adaptive-http-pages.test.tsx — exit 1, 1 file / 1 test failed (18:06:31, 7.57s). Actual CourseDetail link to completed v1 after clearing storage showed loading failure VERSION_LOCKED rather than archive text.

Fix: pass the already loaded VersionStatus into session binding. For adaptive status with frozen sessionId/runId, read that session directly by GET, verify returned mode/session/run identities, discard mismatching cached session and cache the authoritative session. Completed versions therefore remain readable in a fresh tab; no server completion/start guard was relaxed. The fallback creation path preserves historical legacy callers and a status query failure still delegates authority to the service.

GREEN assertions use actual React and HTTP: cleared-cache CourseDetail archived link reads v1 with zero session POSTs, all three completed steps expand, no complete-version action appears, endedAt/session and version progress are unchanged. Direct historical v1 URL with a cache deliberately pointing at v2 restores the v1 binding, still zero session POSTs. An explicit independent start request for completed v1 still returns 409.

Added requested compatibility evidence using the existing completion/mixed-source fixture in one temporary runtime: start real buildServer, GET historical whole-version learning session, legacy review queue and original review session, close/rebuild/listen the same tree and repeat GETs. All real generators/judge are null. Learning session, review item, review session and manifest/content/questions six files retain exact original bytes; legacy records lack the new source field and normalize only in returned DTOs. No network/model call, fallback body, migration or original record rewrite.

Commands/results:

- pnpm test -- tests/web/adaptive-http-pages.test.tsx tests/web/adaptive-learning-page.test.tsx — 2 files / 4 tests passed after fix.
- pnpm test -- tests/acceptance/adaptive-activity-recovery.test.ts tests/review/mixed-source-recovery.test.ts — 2 files / 11 tests passed.
- Final associated command: pnpm test -- tests/web/adaptive-learning-page.test.tsx tests/web/adaptive-http-pages.test.tsx tests/web/version-learning-page.test.tsx tests/web/syllabus-course-page.test.tsx tests/web/ReviewSessionPage.test.tsx tests/acceptance/adaptive-activity-learning.test.ts tests/acceptance/adaptive-activity-recovery.test.ts tests/review/mixed-source-recovery.test.ts --maxWorkers=4 — exit 0, 8 files / 48 tests passed, 18:12:23, duration 7.32s.
- Typecheck initially caught unsupported exact:true in Testing Library ByRoleOptions added in this test; string role names already match exactly, so removed that option. Final pnpm typecheck exit 0.
- pnpm build exit 0, 140 modules, JS 404.03 kB / gzip 120.12; server tsc passed. This is the fresh build used at port 4416.
- git diff --check exit 0. Full suite was not repeated in this fix round.

Fresh actual app verification resource at http://127.0.0.1:4416 (independent hidden Windows PID 51208, runtimeRoot C:/Users/juemuel/AppData/Local/Temp/adaptive-ui-acceptance-e1JTpD). Real HTTP completed the explicit fake three-step v1, and GET versions confirms completed=true, readyCount=plannedCount=completedCount=3, frozen session sess-e80606db6e764c42/run-2f4745bd070d42e3. Historical URL: http://127.0.0.1:4416/learn/courses/c93645437fcba0fde/versions/v1. Existing 4415 process was untouched; 0 real AI requests.

Browser limitation in this fix round: the prior in-app binding (browser 2) disconnected. Read-only discovery returned only Chrome, and the documented iab selector returned Browser is not available: iab. No switch to Chrome, standalone Playwright or previous blocked file resource was attempted. The fresh build's visual archive recheck is therefore unverified; actual React+HTTP fresh-tab assertions above are GREEN, and fresh 4416 URL remains available for manual/independent review. Previously saved desktop/390px screenshots remain the original Task 5 acceptance, not evidence of this fix round.
