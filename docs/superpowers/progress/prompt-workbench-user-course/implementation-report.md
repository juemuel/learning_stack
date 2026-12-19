# User course entry implementation

Default adaptive course-design entry now asks “你想学什么” outside advanced folds. The original sentence maps to the existing custom startContext seed with courseId workbench-user-course, draftRevision 0, references [], and source user. Only whitespace validation trims. Preview signatures include the sentence and source mode; late previews are discarded. Other starts and the compatibility branch safely use example/custom inputs while retaining the sentence. Unknown confirmations keep the original frozen payload and key without validating later form edits.

Five meaningful new regressions were RED (5 failed), then GREEN. Existing example scenarios explicitly choose their source without weakening assertions. Final affected controller scope: 3 files, 76 tests passed. Typecheck and git diff --check exit 0. Vite production build exit 0, exclusively in web-u1; live dist/web untouched. Built assets: index-BkKfYWSZ.js and index-D9mVp-Ak.css.

Changed source scope: PromptFlowRunPanel.tsx, styles.css, and three existing web test files. No backend, shared contracts, prompts, dependencies, service changes, AI calls, or commits. React check: controlled input, stable hook ordering, no new effects/controller, existing mounted/generation guards and query identity protection retained. Parent owns independent review, native browser acceptance, publication, and the real AI run.

Evidence: user-course-red.txt, user-course-initial-green.txt, user-course-adaptation.txt, user-course-green.txt, user-course-typecheck.txt, user-course-diffcheck.txt, user-course-build.txt, final-source-hashes.json.

ALL SOURCE STOP. No remaining source edits planned.
