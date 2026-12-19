# Task 2 implementation evidence

Plan: D:/proj/learning_stack/docs/superpowers/plans/2026-10-09-prompt-workbench-plan.md
Base: bc72c560 (Task1 independent double PASS); frontend separately committed 52e603c3 by root.

## Actual verification

- task2-red.log: missing manager/store/routes (two test suites RED before implementation).
- task2-revision-red.log: two actual injected filesystem partial-write failures proved final revision was visible half-written and history could read malformed JSON. Both failures were repaired by complete temp + exclusive atomic same-directory hard-link publication.
- Typed route conflict test observed missing code before changing error response to {code,message}; task2-focused-interim.log initially recorded this failure, final focused passes it.
- task2-focused.log: 23 files, 277 tests PASS, including all new prompt tests, root's five real HTTP acceptance cases and all prescribed generator/contract/judge regressions.
- task2-full-suite.log: 122 files PASS / 1 skipped, 1096 tests PASS / 5 skipped. Full suite now green; prior Task1 concurrent adaptive timeouts did not recur.
- task2-typecheck.log: both application and NodeNext server tsc PASS. No source behavior changed after this check; subsequent changes were tests and final EOF normalization only.
- task2-diffcheck.log: no errors. Additional direct check included every untracked Task2 .ts file's trailing line/EOF whitespace (avoids relying on tracked-only diff check).

## Stable source scope

Created src/modules/prompts/{prompt-store.ts,prompt-workbench-service.ts,prompt-routes.ts}, tests/prompts/{prompt-store.test.ts,prompt-routes.test.ts}. Modified only src/server/app.ts for isolated trial injection options and all ambient production factories' common accepted manager/source. No Task1 product changes, shared DTO changes, web changes, root acceptance edits, runtime/data changes, external AI calls, server starts or commits.

## Resulting behavior

Empty configuration root uses builtin accepted 3653eb9b in synchronous immutable cache, draft:null and GET writes no files. Working bundle validation and readonly baseProfile are enforced; restore builtin-default/builtin-development/history affects draft only. Parts and example prerequisites follow draft ?? active profile. Optimistic mutations are serialized, expected values rechecked in lock; immutable content-hash revision persists before atomic pointer, active cache updates only after pointer success. Revision hard-link publish is exclusive, preserves first createdAt, and hides partial writes; the real Windows filesystem tests passed.

Every ambient production generator now receives the exact same manager PromptSource. Before each actual complete, immutable bundle plus nodeId/bundleHash/requestHash/operationId persist independently of prior inputHash/manifests. Production judge usage contains only hashes/identities/time, no request text, student answer, accepted answers or feedback. Persistence failure means zero provider calls. Existing fake/null seams remain.

Strict APIs are GET workspace, PUT draft, POST activate/restore/preview/trials and GET trials/:trialId, with typed {code,message} errors. Preview is the exact production compiler and never calls AI. Trial reservation keyed by server-hashed clientRequestId is durable before one selected-node direct gateway call; concurrent repeats return same trial, changed payload409, missing provider503 unless replaying existing reservation. Bundle/request/raw persist in separate trial paths. Original raw response bytes and SHA are stored before parsing/shape checks; schema results are explicitly shape-only, not teaching acceptance. Provider failure preserves a failed record with no invented raw. On open, queued/running records become interrupted/failed; no automatic gateway call/retry. No curriculum/session/answer/progress writes.

No rulings beyond approved design: same-directory fs.link is the exclusive atomic publication primitive for immutable revisions; pointers use complete temp -> renameWithRetry. Both are native filesystem operations, with no new dependency or arbitrary API path.

Task 2 source is stopped and stable for independent review. Root owns build/dist/other-cwd/browser/4450 verification and final commit.
