# C → D workspace consolidation: read-only audit

Conclusion: D is missing complete feature families developed in C, while D also contains newer user changes that must survive consolidation. A blind overwrite of D with C would discard the completed-version filter and continue-learning card. A source merge plus a D-based build/launcher is required; changing only the running process directory cannot restore the absent source.

No C or D product file, dependency, build, environment file, Git configuration, runtime record or running service was changed by this audit. All outputs are new evidence files under this directory. This is a merge proposal, not an applied consolidation or deployment.

## Inventory

Compared:

- C: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`
- D: `D:/proj/learning_stack/apps/learning-studio`

Scope: recursive `src`, `scripts`, `tests`, plus the eleven explicit root configuration/document files listed in `inventory.json`. Excluded dependencies, builds, `.env*`, Git internals, runtime/data directories, `.mimosa`, `.real-acceptance-runtime` and `.superpowers`. No environment/secret file contents were read or printed.

| Classification | Files | Interpretation |
| --- | ---: | --- |
| C-only | 190 | Mature features, helpers/scripts and regression tests absent from D |
| D-only | 2 | D's untracked comparison scripts; retain |
| Both different, raw bytes | 188 | 133 differ only by CRLF/LF; 55 have text changes |
| Identical raw bytes | 1 | Already equal |

Totals: 379 C files and 191 D files in scope. SHA-256, sizes and classifications for every file are in `inventory.json`; nonidentical files also include HEAD comparisons and merge recommendations. Text equality normalizes CRLF to LF without discarding whitespace or other content.

Semantic merge classes:

- **190 `add-C-feature`**: add C-only files.
- **52 `C-change-D-at-HEAD`**: D still matches its HEAD text; take the mature C text together with its dependent additions.
- **3 `both-changed-from-HEAD`**: manually combine the page, CSS and test identified below.
- **2 `retain-D-only`**: retain D scripts.
- **133 `line-endings-only`**: no semantic merge is needed; preserve D bytes unless formatting is deliberately standardized later.

## D's latest local work

D HEAD: `7ce5aea0465b337505e684eeafe4708b6d52d950`. Per-command `safe.directory` enabled read-only Git queries without changing global configuration; `GIT_OPTIONAL_LOCKS=0` was used by the inventory process to avoid optional index writes. D status contains four tracked modifications and two untracked scripts:

| D path | Evidence and recommendation |
| --- | --- |
| `src/web/pages/CourseDetailPage.tsx` | Newer than the saved visual-fix after baseline. Adds `showAllVersions`, defaults to completed records, falls back to all when none are completed, and keeps the current next version accessible via a continue-learning card. Merge these into C's richer adaptive/imported-course implementation. |
| `src/web/styles.css` | Newer than the saved visual-fix after baseline. Adds 93 lines for `.version-route-head`, `.filter-chips`, `.continue-card`, `.continue-label` and `.continue-title`. Preserve these after bringing in C's workbench/adaptive/teaching CSS. |
| `tests/web/course-detail-page.test.tsx` | Latest D test clicks the all-records filter and checks the continuation card/default completed view. Preserve this behavior while retaining C's newer imported/adaptive-course and legacy-access tests. |
| `src/web/pages/CourseMapEditorPage.tsx` | D's modified HEAD adds muted loading and the `course-map-editor` root class. Its current content already matches C modulo line endings; preserve D's current file. |
| `scripts/compare-generation-quality.ts` | D-only, untracked; retain. |
| `scripts/compare-v2-learning.ts` | D-only, untracked; retain. |

The prior `workbench-visual-fix/final-source-hashes.json` and `after-1-*` files establish that both C visual files still match their accepted baseline, while D page/CSS have changed afterward. This is recorded as `visualBaseline` in the inventory. It independently confirms the D additions are later work, not random formatting divergence.

Saved comparisons: `CourseDetailPage-C-vs-D.diff`, `styles-C-vs-D.diff`, `course-detail-test-C-vs-D.diff`. `git diff --no-index` exit 1 is expected for differences.

For the page merge, retain C's imported-course/adaptive runtime detection, ready-state badges, completed-version detail links, full legacy-access/error handling and `WorkbenchCourseReturn`. Layer D's completed/all view and continuation card over that state model. Do not revert C's async load/state handling to D's older implementation. Ensure the continuation card uses the real next incomplete version, preserves sequential locking, and does not hide completed-version detail links. C's imported-route test currently expects a locked future row in the default view; after the D filter is merged, that expectation should be checked in the explicit all view.

## Complete features present in C and absent from D

This is not limited to a few workbench files; the C-only source groups include:

| Feature family | Representative files and dependent changes |
| --- | --- |
| Adaptive Activity generation/learning/recovery | Eleven `src/modules/adaptive/*` modules plus `shared/adaptive-contracts.ts`, source resolver, completed-version details, teaching view, server and learning/review integration changes. Includes intent/job/input/evidence handling, quality gates, immutable snapshots, recovery and the mechanical knowledge-point tag codec. |
| Prompt configuration and flow execution | Thirty-two `src/modules/prompts/*` modules, default bundles/transfers, compiler/catalog/layouts, flow registry/input/executor/store/service/routes and `shared/prompt*-contracts.ts`. D lacks the prompt workbench itself. |
| Candidate preview, isolated publication and library | Candidate store/service/publisher/routes, library service/routes and shared DTOs, preview page, source picker, course return/publication components and clients. Includes full imported payload/provenance verification and safe compact reads. |
| History archive | Independent archive store/service/routes, nullable summary metadata and filtering/cursor contract, archive UI/client integration and tests. |
| Teaching rendering and grounded imports | Formula/section/activity views; legacy/additional course import helpers, assessment format mapping, contract evidence paths, metaphysics teaching profile and related learning/catalog pages. |
| Regression and diagnostic coverage | 100 C-only tests; 10 existing test files changed while D still matches HEAD. C also adds 10 acceptance/import/quality scripts. |

Count detail: C-only adaptive modules 11, prompt modules 32, shared modules 5, web files 26, scripts 10, tests 100. Other C-only source files are review/syllabus integration helpers. The inventory lists every path, avoiding a selective copy that leaves unresolved imports.

The 52 shared substantive C changes include `src/server/app.ts`, API contracts, generation providers/service, learning/review stores/services, syllabus contract/outline generators and stores, catalog/router/learning pages, README/architecture and server TypeScript config. They must move with the feature additions. D's HEAD-based comparison provides evidence that these files do not currently contain separate local D text changes to preserve.

## Package/configuration and fixed paths

`package.json` dependencies, engines and scripts match; the lock/workspace files and front-end/Vitest configs match in text. No dependency-name/version migration is required by the source comparison. Installed `node_modules` were deliberately excluded, so this audit does not claim the installed dependency trees are identical.

The server TypeScript config has a real C addition: `resolveJsonModule: true`. Preserve it because prompt defaults/transfers are imported JSON. Other differences in that file are layout. README and ARCHITECTURE contain substantive C documentation updates and should accompany the source features.

No fixed `C:/...` or `C:\...` path was found anywhere in the scoped app code/config/scripts/tests. The application can be rooted at D; the operational pin is in deployment/restart scripts outside the app. The inventory's `operationalCPathReferences` identifies these representative scripts, each assigning the C application root at line 2:

- `docs/superpowers/progress/workbench-archive/deploy.ps1`
- `docs/superpowers/progress/workbench-visual-fix/deploy.ps1`
- `docs/superpowers/progress/workbench-visual-fix/deploy-round2.ps1`
- `docs/superpowers/progress/workbench-library/restart-live-round5.ps1`
- `docs/superpowers/progress/workbench-library/restart-live.ps1`

Create the next launcher/build/deploy procedure against **D's app root, D build output and D working directory**. Preserve historical evidence scripts rather than silently rewriting them. Any reusable future sync/deploy helper that still targets C must be retired or point to D; otherwise later improvements could again go into the isolated tree. Existing absolute D evidence paths in tests are not C launcher dependencies and should remain within their established fixture/evidence context.

Keep the current environment and runtime/data roots in place; do not migrate them by copying excluded C folders. Verify D's installed toolchain separately, build from D, and confirm the exact launched process consumes D's compiled server and D's web assets on 4450. The root task owns that action after the merge and review.

## Recommended merge and validation sequence

1. Snapshot D's scoped source/config and all local D modifications, then confirm inventory hashes still match before applying. Preserve `.env`, dependencies, runtime directories and prior evidence.
2. Add the 190 C-only files and apply the 52 substantive C files whose D text still matches HEAD, as one coherent feature set. Retain the two D-only scripts and line-ending-only D files.
3. Merge only the three both-changed page/CSS/test files as described above. Preserve D's CourseMapEditor edit, which already agrees with C. Review the final diff around imported/adaptive routes and the completed-record filter.
4. Typecheck/build/test **from D**. Include the mature adaptive/review/generation suites, prompt/flow/library/archive/preview/navigation tests, and the combined course-detail filter/imported/legacy tests. No build or test was run by this read-only inventory task.
5. After source and build review, use the parent's precise idle-process deployment procedure to switch source/build/launch root to D, keep the current runtime root, confirm asset hashes and actual process command/working directory, then verify the existing accepted course/workbench/archive/continuation paths without unnecessary AI calls.

Evidence process: `inventory.mjs`, `enrich.mjs`, `inventory.json`, `inventory.log`. An initial Git exclude override using Windows `NUL` failed before inventory output; `inventory-git-exclude-error.log` preserves it. The retry uses an empty per-command exclude override and exited 0. No global Git setting was changed.
