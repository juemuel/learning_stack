# Task 1 independent source review

Reviewed base: `03d22bf8`. Reviewed the locked `task-1-report.md`, staged `task-1-review-package.txt`, governing design and implementation plan, relevant complete implementation/production-helper files, and new fixture/test assertions. Product source remained unchanged during this review.

**Spec: FAIL. Quality: FAIL.** Three blocking findings require focused fixes and re-review before Task 2 consumes the locked backend contract.

## Blocking findings

### R1 — [P1] Preserve the production learning-design input before awaiting

Location: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/syllabus/ai-learning-design-generator.ts:55` (also lines 43–48 and 13–14).

The extraction changes observable production behavior: the old generator computed `formatGroundingForPrompt(input.references, snapshot).sourceLabels` before its first await. The extracted helper now computes those labels after both `recordUse` and `gateway.complete` have returned, using the caller's unfrozen `input`. Although request compilation receives a clone, the helper does not receive that clone.

Trigger: start `generate(input)`, wait until the recording gateway has received a request containing `ORIGINAL_REFERENCE`, change `input.references[0].label` to `MUTATED_AFTER_CALL`, and complete the pending gateway response. The actual probe returned `grounding.userSources=["MUTATED_AFTER_CALL"]` even though the actual request contains only `ORIGINAL_REFERENCE`. This silently misattributes model grounding and violates the design requirement that formal helper extraction retain production semantics and use the actual frozen reference source labels. Flow execution itself clones its prepared context, but that does not protect the original production caller modified by this PR.

Minimal fix: clone/freeze the input before the first await in `AiLearningDesignGenerator.generate`, use that same captured input for request compilation and `materializeLearningDesign`, or pass previously captured grounding into the shared helper. Keep the original production and flow callers on the same helper. Add a deferred production-generator regression that mutates the caller's references while awaiting and checks request/result source conservation.

### R2 — [P2] Expose the complete validated example start context through the shared preview DTO

Location: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-flow-service.ts:21`; supporting source: `src/modules/prompts/prompt-flow-input.ts:79` and `src/shared/prompt-flow-contracts.ts:22`.

The locked report explicitly defines `processedSeed` as only an array of transfer interpreter results. Those results carry partial mapping sources; they do not expose `PreparedFlow.context`. Workspace has no complete example context field or endpoint either. For the `activity-editor` example, the actual validated context has `originalRequest` and `draft`, whereas the entire transfer preview contains neither property. Plan/draft examples similarly lose essential identity/context fields.

Trigger: open any middle-node example preview and attempt the plan's Task 2 “查看复制为custom编辑” interaction. The browser cannot obtain the exact complete, schema-valid example without inventing or duplicating server example construction. Copying `processedSeed` into `startContext` fails validation; importing the Node-dependent preparation module into the frontend is not the locked HTTP/DTO contract. This is a missing backend capability needed before Task 2 can be implemented as specified, rather than a cosmetic UI omission.

Minimal fix: return a clone of the actual validated `prepared.context` through a documented shared DTO field (for example, `startContext: unknown`), or explicitly type `processedSeed` as `{startContext, transfers}`. Preserve all transfer results separately and update the locked report. Add zero-call HTTP round-trip tests for every allowed branch/start: preview example, copy the returned complete context into a custom preview, and verify equivalent preparation and successful validation, including editor/assessment original requests.

### R3 — [P2] Validate contract equality for compat version contexts without adaptive identity

Location: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-flow-input.ts:57` (equality currently lives at line 35).

`checkFlowActivityContext` contains the required `learningDesign === teachingNorms.learningDesign` check, but preparation invokes it only when `activity.identity` exists. A real `VersionGenerationContext` does not require or declare adaptive identity. Therefore a custom `compat-version`/`version-content` context can contain two individually schema-valid, conflicting learning designs and bypass the cross-field check. The shipped example includes an extra identity, so existing example-start tests do not cover the ordinary production shape.

Trigger reproduced: take the version-content example, remove the optional extraneous identity, clone `learningDesign`, and change only its competency goal while leaving `teachingNorms.learningDesign` untouched. `prepareFlow` accepts it. A complete isolated run with the explicit recording gateway makes one call and finishes `succeeded`, with both structural and deterministic validation `passed`. The existing version quality gate checks selected contract/norm constraints but does not establish equality between these two contract objects. This violates design §3's pre-reservation cross-field rule and leaves downstream prompts with conflicting teaching authority.

Minimal fix: apply the contract-equality invariant independently of adaptive identity whenever the legal starting context carries both design fields, including `VersionGenerationContext`. Keep adaptive identity/plan checks scoped to their proper types; do not require fake adaptive IDs for compat input. Add preview and POST rejection tests using the actual identity-free version context; assert readable field path, HTTP 400, zero reservations, and zero gateway calls. Retain a matching identity-free compat context success case.

## Checked behavior and evidence

- The fixed registry constrains branch/node order and performs only one direct gateway call per AI step. Existing production compiler is shared. The adaptive helper exports preserve their bodies; outline and one-shot extraction preserve their previous call behavior. The learning-design exception is R1.
- Plan preflight validates the complete persisted plan and passes only `{slots, requiredCoverage}` to `validatePlan`. Adaptive identity, slot equality/dependencies, unknown evidence, independent-seed requirements, assessment condition, repairable editor draft, and strict assessment payload checks are present.
- Transfer operations enforce fixed step keys, count/order, targets, sources, and pointers; the same interpreter powers processing preview and execution. The actual downstream marker/mapping tests compare requests and outcomes, rather than merely repeating implementation expressions.
- Flow submission copies caller data before its first await. The executor persists request and immutable call marker plus a checkpoint before invoking the gateway, persists raw before decode, and retains upstream results when later gates fail. Final activity gate explicitly has `published:[]` and `semanticReviewer:null`. No formal course writer/service is invoked from these new modules.
- Reservation serialization, identical-key replay/provider-off reads, immutable raw/config publication, configuration CAS, interruption recovery, artifact/ledger checksums, and the intentionally paused call-marker publication window are covered by focused assertions. This review does not claim cross-process writer support or physical power-loss durability beyond the stated implementation.
- Recorded evidence inspected: `task-1-green.txt` contains 21 files / 281 tests passing; `task-1-checksums-green.txt` contains 3 files / 19 tests passing; `task-1-typecheck.txt` records both TypeScript commands without diagnostics. These existing passes do not cover the three findings above.
- Review-only probes: `task-1-review-probes.mts`; actual output: `task-1-review-probes.txt`. Ran with `pnpm exec tsx D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/task-1-review-probes.mts`, exit 0. The probe intentionally reports observations, not a green acceptance assertion. Only in-memory/explicit recording gateways were used; the single compat execution writes exclusively to the new `review-probe-runtime-*` directory under this evidence folder.
- No product edits, services started, network/provider calls, subagents, full-suite runs, builds, or commits were performed by this reviewer.

## Minor suggestions (not source-gate blockers)

- `prompt-flow-store.ts:35` handles pending/seeded steps as `FLOW_STEP_NOT_READY`, but an intentionally skipped assessment step falls through to a missing-artifact `RECOVERY_REQUIRED`. Treat skipped/no-artifact details as an intentional no-output response as well; the run already contains its skip reason. This avoids a misleading corruption diagnostic when a client inspects a skipped branch.
- Reformat the new dense multi-statement implementation lines and reduce `any` in prepared/executor state incrementally. The current compact form makes subtle branch-specific invariants such as R3 difficult to audit. No broad refactor is necessary for these focused fixes.

Re-review scope: R1 production input capture regression, R2 complete example/custom preview round-trips and locked DTO/report update, R3 compat preflight rejection/success cases, plus related focused suites/typecheck. Task 2 remains gated on resolving these three findings.
