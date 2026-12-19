# Task 1 scoped independent re-review

**Spec: PASS. Quality: PASS.** R1, R2, R3 and the skipped-step detail issue are resolved. No remaining blocking finding in this re-review scope. The locked backend DTO is ready for Task 2 frontend consumption; root may commit the reviewed source.

Reviewed the round-1 fix packet, the complete relevant current source and regression file, the authoritative D-path design and implementation plan, the original review, the recorded focused GREEN/typecheck output, and the appended round-1 section of `task-1-report.md`. Source root: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. Root staged the fix packet during this review without changing source.

## Findings resolved

- **R1 — PASS.** `src/modules/syllabus/ai-learning-design-generator.ts:47` captures a deep copy before either await. Request compilation at line 49 and shared materialization at line 59 receive the same captured input and prompt snapshot. The flow executor still calls that same materializer. The two deferred regressions pause `recordUse` and `gateway.complete` separately, mutate the caller's references, and verify one request retaining `ORIGINAL_REFERENCE` and a result whose grounding contains only that original source. Caller mutation can no longer change attribution after request compilation.
- **R2 — PASS.** `src/shared/prompt-flow-contracts.ts:22` adds required `FlowPreview.startContext: unknown`. `src/modules/prompts/prompt-flow-service.ts:36` returns a clone of the actual `prepareFlow`-validated context; `processedSeed` remains the separate transfer result array. No reconstructed or partial transfer object substitutes for the context. All nine legal branch/start pairs (six adaptive, three compat), in both accepted and development profiles, complete example-to-custom HTTP preview round-trips. The tests check context equality, unchanged processing results, hashes and call limits, editor/assessment original requests and payload presence, zero gateway calls and an empty runtime root. The appended report explicitly supersedes the old field list and locks this additive DTO.
- **R3 — PASS.** `src/modules/prompts/prompt-flow-input.ts:36` centralizes design equality; adaptive checks call it at line 51, and the identity-free compat path calls it at line 93 after schema validation. `PromptFlowService.start` completes preparation before `store.reserve`, so conflicting designs fail before reservation. Both preview and start HTTP tests require 400 `INVALID_FLOW_CONTEXT` with `startContext.learningDesign`, zero recorded calls and no files. The matching identity-free context still previews and succeeds with exactly one recorded `version-content` call. No fabricated adaptive identity is required.
- **Skipped detail — PASS.** `src/modules/prompts/prompt-flow-store.ts:39` treats skipped steps without an artifact as intentional absence. It returns 404 `FLOW_STEP_NOT_READY` with the stored reason. The regression verifies all three skipped assessment-related steps. The prior `read` validation and the executed/artifact-present `readDetail` path remain intact, so required artifact corruption is not reclassified as ordinary absence.

## Verification and limits

Fresh reviewer run from the source app directory:

```text
pnpm exec vitest run tests/prompts/prompt-flow-review-fixes.test.ts --maxWorkers=2
exit 0; 1 test file passed; 23 tests passed; 1.43 seconds
```

Fresh staged `git diff --cached --check` produced no diagnostics. Inspected implementer evidence: `task-1-fix-1-green.txt` records 22 files / 304 passing tests, and `task-1-fix-1-typecheck.txt` records both application and server TypeScript checks without diagnostics; the updated report records exit 0 for both commands. Those broader commands were not repeated by this reviewer.

This is a focused re-review of the identified fixes, not a second whole-backend review. No new product/test source edits, service starts, real provider/network calls, subagents, full-suite runs, builds or commits were performed. The isolated regression uses explicit recording gateways and temporary runtime directories. Software-only validation, semantic `not-run`, single-writer storage scope and the remaining Task 2/root browser/build/deployment gates still apply.
