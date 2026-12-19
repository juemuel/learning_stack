# Task 1 backend implementation report

status: DONE
source gate: awaiting independent review; no commit
source writes: stopped after root-requested EOF-only cleanup
base HEAD: 03d22bf8
branch: codex/adaptive-activity-learning
source root: C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio
evidence root: D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial

## Outcome and scope

Implemented a fixed, durable backend flow runner with a single exported frontend/backend DTO, typed transfer configuration, real production request compilation and pure adapter/gate reuse. Default adaptive complete flow calls 5 AI nodes; fixed symbolic condition calls 6; compat complete flow calls 3. Each legal start executes only the remaining branch. answer-judge remains exclusively in the existing single-node workbench.

All validation/call-count evidence uses the explicitly recorded test gateway. No real provider, service start/stop, dist build, formal learner history read, course approval, publishing, session/attempt/completion creation, accepted prompt modification, environment change or production budget change occurred. Original single-node APIs and PromptBundle schema 1 are preserved. Source is ready for root's independent review; frontend/build/browser/deployment gates remain Task 2/root work.

## Changed files

New production files (relative to source root):

- src/shared/prompt-flow-contracts.ts
- src/modules/prompts/prompt-flow-registry.ts
- src/modules/prompts/defaults/flow-transfers.json
- src/modules/prompts/prompt-flow-transfers.ts
- src/modules/prompts/prompt-flow-transfer-config.ts
- src/modules/prompts/prompt-flow-input.ts
- src/modules/prompts/prompt-flow-store.ts
- src/modules/prompts/prompt-flow-executor.ts
- src/modules/prompts/prompt-flow-service.ts
- src/modules/prompts/prompt-flow-routes.ts

Modified production files:

- src/modules/adaptive/ai-adaptive-generator.ts — only export the existing needsAssessmentReview, conservedAssessmentFinal, normalizeActivityOutput functions.
- src/modules/syllabus/ai-contract-generator.ts — extract materializeContractDraft and call it from generate.
- src/modules/syllabus/ai-learning-design-generator.ts — extract materializeLearningDesign and call it from generate.
- src/modules/syllabus/ai-outline-generator.ts — extract checkOutlineDraft and call it from generate.
- src/modules/generation/oneshot-version-generator.ts — extract materializeVersionPayload and call it from generate.
- src/server/app.ts — register flow service/routes with the same trialGateway/model and isolated runtimeRoot/prompt-workbench.

New test files:

- tests/prompts/fixtures/prompt-flow-fixtures.ts
- tests/prompts/prompt-flow-transfers.test.ts
- tests/prompts/prompt-flow-service.test.ts
- tests/prompts/prompt-flow-store.test.ts
- tests/prompts/prompt-flow-routes.test.ts
- tests/prompts/prompt-flow-invariants.test.ts
- tests/prompts/prompt-flow-faults.test.ts
- tests/prompts/prompt-flow-preflight.test.ts
- tests/prompts/prompt-flow-checksums.test.ts

Baseline typing correction, explicitly authorized by root: tests/web/PromptWorkbenchPage.test.tsx adds the missing generic Awaited<ReturnType<PromptClient['preview']>> to the already-existing deferred Promise mock. Behavior remains unchanged; that web regression file is included in the final passing command. No frontend product code changed.

Root requested trimming extra trailing empty lines in staged new files; applied EOF-only cleanup to 19 new files after all tests passed. No logic changed afterward.

## Locked DTO

The sole contract is src/shared/prompt-flow-contracts.ts. Field names below are final for Task 2.

- FlowKind: adaptive-activity | compat-version.
- FlowStatus: queued | running | succeeded | failed | interrupted.
- StepStatus: pending | running | succeeded | failed | skipped | seeded.
- FlowSelector: {kind:index,value:number} | {kind:id,value:string}.
- TransferTemplateId: outline-input-transfer | version-select | plan-context-transfer | slot-select | activity-context-transfer.
- SafeOp: {op:map-field,target,source,pointer} or {op:select-version|select-slot,selector}. FlowMapTarget=userBrief|references|previousSummaries|history. FlowMapSource=flow.seed|flow.contract|flow.seedHistory|empty-reference-set|empty-summaries|empty-history. Runtime fixed per-step target/source/pointer/op/order/count allowlists apply in addition to the union type.
- FlowTransferBundle: schemaVersion:1; steps:Record<TransferTemplateId,{label,safeOps}>.
- FlowTransferRevision: revisionId, transferHash, bundle.
- FlowTransferHistory: revisionId, transferHash, createdAt:string|null, builtin:boolean.
- FlowSeedHistory: previousSummaries:string[]; history:Array<{source:ContentSource,summary,coveredGoals:string[]}>.
- FlowStartInput: clientRequestId, flowKind, startNodeId, promptBundle, transferBundle, contextSource:example|custom, optional startContext, optional seedHistory, continuationMode:first-slot-only|independent-seed.
- FlowPreviewInput: Omit<FlowStartInput,'clientRequestId'>. Do not send clientRequestId to preview.
- FlowStepTemplate: templateStepId, kind:ai|process|condition|gate, nodeId|null, operationId|null, label, readonly, inputDescription, outputDescription.
- FlowEdgeTemplate: edgeId, fromTemplateStepId, toTemplateStepId.
- FlowSelected: requested:FlowSelector, id|null, index|null, total|null, source:generated|example-seed|custom-seed.
- FlowSelections: version:FlowSelected, slot:FlowSelected, continuationMode.
- FlowProcessingResult: templateStepId, status:computed|deferred, input, output, inputHash, outputHash|null, changes:Array<{target,source,pointer,value,valueHash}>, requiredSources:string[], warnings:string[].
- FlowPreview: flowKind, startNodeId, promptHash, transferHash, contextSource, steps, edges, maxAICalls, minAICalls, versionCount|null, slotCount|null, selections, processedSeed, warnings. processedSeed is the array of results from the same transfer interpreter for available seed inputs; unavailable outline/plan dependencies are deferred with requiredSources. It contains no generated upstream guesses.
- FlowStepRecord: stepId, templateStepId, kind, nodeId|null, operationId|null, status, reason|null, startedAt|null, finishedAt|null, durationMilliseconds|null, callStarted|null, inputHash|null, outputHash|null, requestHash|null, responseHash|null, artifactAvailable, issues:string[]. callStarted is an added explicit committed marker for consistent call-count reads.
- FlowTransition: eventId, seq, edgeId, fromStepId, toStepId, status:entered|completed|skipped, at, reason|null.
- FlowValidation: scope:single-activity|one-version, structural:passed|failed|not-run, deterministic:passed|failed|not-run, semantic:not-run, issues:string[], gateVersion|null, checkedAt|null.
- FlowRun: flowId, flowKind, startNodeId, status, promptHash, transferHash, executionHash, model|null, activeStepId|null, activeEdgeId|null, revision, maxAICalls, actualAICalls, steps, transitions, contextSource, selections, startedAt|null, finishedAt|null, durationMilliseconds|null, validation, error:{code,stepId|null,message}|null.
- FlowStepDetail: flowId, stepId, record:FlowStepRecord, input, output, request:{system,user,providerThinking?}|null, raw|null, callStarted|null, inputHash, outputHash|null, requestHash|null, responseHash|null, normalization:unknown[], gate:unknown|null. normalization presently contains exactly the formal missing aiEnhanceFeedback=false change records; gate contains the actual formal helper result.
- FlowAllowlist: templateStepId, target|null, op, sources:Array<{source,pointer,type:string|references|summaries|history}>.
- FlowWorkspace: registry:Record<FlowKind,{steps,edges}>, allowedStarts:Record<FlowKind,PromptNodeId[]>, defaults, active, draft|null, history, safeOps, provider:{configured,model|null}, workflowVersion.
- FlowSaveDraftInput: expectedDraftRevisionId:string|null, bundle.
- FlowActivateInput: expectedDraftRevisionId:string, expectedActiveRevisionId:string.
- FlowRestoreInput: expectedDraftRevisionId:string|null, revisionId:string.
- FlowProcessingPreviewInput: transferBundle, templateStepId, inputSource:example|custom, optional input.

stepId is flowId-step-NNN; templateStepId is the fixed registry identity; nodeId is only the AI identity. UI must use actual activeStepId/activeEdgeId, never infer them from selected node. Missing/not-executed pending or seeded step detail returns 404 FLOW_STEP_NOT_READY; unknown step returns 404 FLOW_STEP_NOT_FOUND. Failed or running steps with actual artifacts remain inspectable.

## Locked service and HTTP

PromptFlowService.open({root:string,gateway:AIGateway|null,model:string|null}):Promise<PromptFlowService>. root is runtimeRoot/prompt-workbench, with flow-config and flows as separate children.

Methods:

- workspace():Promise<FlowWorkspace>
- saveDraft(input:FlowSaveDraftInput):Promise<FlowWorkspace>
- activate(input:FlowActivateInput):Promise<FlowWorkspace>
- restore(input:FlowRestoreInput):Promise<FlowWorkspace>
- preview(input:FlowPreviewInput):Promise<FlowPreview>
- processingPreview(input:FlowProcessingPreviewInput):Promise<FlowProcessingResult>
- start(input:FlowStartInput):Promise<FlowRun>
- get(flowId:string):Promise<FlowRun>
- step(flowId:string,stepId:string):Promise<FlowStepDetail>

registerPromptFlowRoutes(app:FastifyInstance,service:PromptFlowService):Promise<void>.

All routes below have /api/prompt-workbench prefix:

- GET /flow-workspace → workspace; no provider call, empty root remains empty.
- PUT /flow-config/draft → saveDraft body above.
- POST /flow-config/activate → activate body above.
- POST /flow-config/restore → restore body above; builtin-flow-default is valid.
- POST /flow-preview → FlowPreviewInput; no provider calls or reservation.
- POST /flow-processing-preview → FlowProcessingPreviewInput; editable transfers only; no AI.
- POST /flows → FlowStartInput; 202 FlowRun.
- GET /flows/:flowId → FlowRun.
- GET /flows/:flowId/steps/:stepId → FlowStepDetail.

Strict HTTP bodies reject undeclared fields. Errors are {code,message}; invalid input/config 400, key/CAS conflict 409, provider absent 503 AI_UNAVAILABLE, corrupt required persisted data 409 RECOVERY_REQUIRED. Same-key identical validated submitted body returns the old run, including with provider disabled. Same-key changed body returns 409 FLOW_KEY_REUSED.

Concrete request shape for the default complete run: {clientRequestId:'explicit-unique-key',flowKind:'adaptive-activity',startNodeId:'course-contract',promptBundle:<workspace prompt bundle>,transferBundle:<flow workspace active.bundle>,contextSource:'example',continuationMode:'first-slot-only'}. For preview remove clientRequestId. For custom replace contextSource with custom and supply the complete startContext; example cannot also carry startContext.

## Formal helper reuse

Every generated request uses existing compilePromptRequest. No second AI generator or nested production service is used.

- parseAdaptiveJson(raw:string):unknown — existing production strict parser, reused for all flow decode steps. Original raw remains byte-for-byte separate.
- needsAssessmentReview(originalRequest:AIGatewayRequest):boolean — original function exported, used both by AIAdaptiveGenerator and flow preview/condition.
- conservedAssessmentFinal(edited:unknown,final:unknown):void — original function exported; used by the formal generator and the flow conservation gate.
- normalizeActivityOutput(output:unknown):{payload:unknown,changes:AdaptiveNormalizationChange[]} — original function exported, used by both callers.
- materializeContractDraft(parsed:unknown,input:ContractGenerateInput):ContractDraftRecord — extracted in ai-contract-generator.ts; its formal generate now calls the same function, preserving schema and domainModeUnresolved behavior.
- materializeLearningDesign(parsed:unknown,input:LearningDesignGenerateInput,snapshot:PromptSnapshot):LearningDesignContract — extracted in ai-learning-design-generator.ts; formal generate and flow call it. Outer contract wrappers fail; actual formatGroundingForPrompt(input.references,frozenSnapshot).sourceLabels overwrites model userSources.
- checkOutlineDraft(parsed:unknown,approvedContract?:OutlineGenerateInput['approvedContract']):OutlineDraft — extracted in ai-outline-generator.ts; formal generate and flow share the schema/contract-conservation check.
- materializeVersionPayload(parsed:unknown):GeneratedVersionPayload — extracted in oneshot-version-generator.ts; formal generate and flow share the minimal three-part payload adapter.
- Existing runContractQualityGate, runLearningDesignQualityGate, versionTeachingPlanSchema, validatePlan, remainingLoadBudget, validateActivity and runQualityGate are directly reused. Full persisted plan is schema checked before validatePlan gets only {slots,requiredCoverage}. Final adaptive gate explicitly receives published:[] and semanticReviewer:null.

Draft diagnostic success means the check executed. A repairable nonempty object with missing completionRule reaches editor with real diagnostic issues in development; accepted does not add diagnostics to its original request layout. Invalid JSON/null/array/empty root stops. Final gate remains mandatory. Assessment conservation failures stop before normalize/final gate.

## Durable execution and consistency

prepareFlow clones/validates submission synchronously before the first await. Snapshot includes both complete bundles, real seed, workflow/gate versions, selectors and history provenance. executionHash covers the prepared immutable execution data; reservation payloadHash covers only the submitted validated body and does not include generated flow IDs/timestamps.

Config uses complete immutable revision publication via temp+exclusive same-directory hard link; pointer atomically changes under per-instance serialized CAS. Cache is not changed before successful persistence. GET/open without pointer writes no defaults. Restore only changes draft. A running flow owns its copied bundles, so caller/config edits across awaits do not change requests.

Before AI complete: actual input/request are persisted, immutable call-started marker is published, and its ledger checkpoint is persisted. actualAICalls counts committed callStarted records. Before decode: exact raw is published exclusively, then its hash/artifact are persisted. A failed write stops downstream calls. Per-step output/state is committed before entering the next edge.

GET validates the committed snapshot/ledger and committed artifacts. A detail published ahead of its ledger checkpoint can be ahead while the old committed call count remains readable: a dedicated paused-publication test performs 20 reads during that exact window, all successful with zero committed calls/provider invocations. Both disk ledgerHash and detail artifactHash cover metadata (including validation/gate/status), in addition to input/output/request/raw hashes; these disk envelope fields are not added to HTTP DTO.

Restart considers only published reservations. queued/running becomes interrupted, preserving callStarted and raw even if their final checkpoint was not written; no provider call resumes. Required snapshot, ledger, step artifact, request/call-started or raw corruption fails closed instead of replacing with latest config or a sample. Raw is immutable and byte hash checked.

A single service instance/writer per runtime root is the supported contract. No cross-process shared-root coordination is claimed. Existing interrupted artifacts are diagnostic records, never retroactively declared successful.

## Recording fixtures for root/browser runner

Import tests/prompts/fixtures/prompt-flow-fixtures.ts with tsx in an isolated recording runner. Exports:

- recordingFlowGateway({symbolic?:boolean,transform?:(node,payload,request)=>unknown}) → {gateway,requests,nodes}
- flowInput(overrides={}) → test submission
- waitForFlow(service,flowId)
- fixtureDesign
- firstJson(text), allJson(text)
- payloadForContext(ctx,marker)

recordingFlowGateway recognizes actual compiled system strings for BOTH ACCEPTED_PROMPTS and DEVELOPMENT_PROMPTS. It never changes actual request.system. Root can wrap gateway.complete to record/delay the real request, then delegate to the recording gateway. This test-only fixture is not imported by production.

Outputs downstream of contract/design are generated from the actual incoming context: outline uses the supplied conserved design, plan uses its incoming blueprint goal/sections, draft/editor use real selected slot, assessment preserves actual edited payload, compat emits a schema-valid bound question plus actual required sections. Unique contract-marker/outline-marker/plan-marker/draft-marker are asserted in the downstream real requests.

The fixture deliberately reports wrong model userSources; the compat test confirms raw decoded wrong labels, different materialize hashes, actual frozen reference labels in downstream outline, and exactly 3 calls. null transformations remain null rather than being silently replaced by a successful fixture.

## TDD and verification evidence

Initial absent-module probe was corrected into executable placeholder methods before the recorded baseline RED. task-1-red.txt is the real behavioral RED: 2 files, 3 executed tests failed, exit 1 (workspace/preview/transfer not implemented).

Other recorded RED evidence:

- task-1-durable-red.txt: 6 executed durability tests; 2 failed and 4 passed; exit 1. The HTTP module was then absent (one failed collection suite, explicitly recorded). Failures were persist-before-call accounting and partial call/raw recovery.
- task-1-invariants-red.txt: 35 executed tests; 12 failed, 23 passed; exit 1. Included the compat fixture's missing required question, null fixture fallback/aliasing, and Windows 5-second test timeouts. Actual ledgers were inspected before corrections; gates were never relaxed. Final invariant matrix is 35/35 green.
- task-1-faults-red.txt: 11 tests; 1 failed, 10 passed; exit 1, proving missing explicit empty history source provenance. Corrected via the same interpreter.
- task-1-preflight-red.txt: 4/4 failed, exit 1, proving unvalidated conflicting outline contracts, extra assessment/request fields, and wrong pending-step error. All four then green.
- task-1-checksums-red.txt: 2/2 failed, exit 1, proving gate/ledger metadata corruption was not detected by payload-only hashes.
- task-1-checksums-green.txt: 3 files, 19 tests passed, exit 0 (checksum + store + faults).

Final command (source-root cwd):

pnpm exec vitest run tests/prompts tests/generation/oneshot-prompt-contract.test.ts tests/acceptance/prompt-workbench.test.ts tests/syllabus/contract-generator.test.ts tests/syllabus/learning-design-generator.test.ts tests/syllabus/outline-generator.test.ts tests/adaptive/adaptive-provider.test.ts tests/adaptive/adaptive-assessment-review.test.ts tests/adaptive/adaptive-normalization.test.ts tests/web/PromptWorkbenchPage.test.tsx --maxWorkers=2

Result: exit 0; 21 files / 281 tests passed; 26.25 seconds. Log: task-1-green.txt. New flow suite contains 62 tests.

pnpm typecheck

Result: exit 0; both tsc --noEmit and tsc -p tsconfig.server.json --noEmit pass. Log: task-1-typecheck.txt. Initial baseline deferred Promise mock typing failure was fixed only as authorized by root.

The focus command includes original 18 exact request golden checks, 9-node independent workbench behavior, formal adapter output/call budget tests, assessment preservation and normalization tests, plus the specifically corrected old web mock test. No unrelated full-repository run or dist build was executed.

Verified complete/adaptive 5, symbolic 6, compat 3; adaptive starts outline/plan/draft/editor/assessment 4/3/2/1/1 for the supplied normal/assessment seeds; compat outline/version starts 2/1. Invalid known contexts/configs make zero reservations and zero calls. Unknown generated selector out-of-range retains two upstream calls and stops before plan. Later dependent slot refuses without independent-seed, then succeeds while preserving real dependsOn and empty learner evidence.

## Risks and remaining gates

- Software/HTTP/production-helper behavior is verified with explicitly labeled recording fixtures. No real model teaching quality or semantic acceptance is claimed; validation.semantic is always not-run.
- Single Activity local gate checks no published history. Compat is explicitly one-version.
- File-backed checkpoint writes/read validation are real and may take variable time on Windows. UI should poll actual state; no percentages/ETA should be inferred. Test timeout for the larger invariant/fault matrices is 20 seconds.
- Backend DTO/source is complete but independent source review is still required before Task 2 depends on it. Build/browser/refresh/animation/reduced-motion/4450 safety verification is still root/Task 2 work.
- No source commit was made. Root owns staging/review/commit. All final source writes have stopped.



## Independent review fixes — round 1 (current contract and source state)

status: DONE (implementation fixes; independent re-review pending)
source gate history: initial independent review was Spec FAIL / Quality FAIL, with R1/R2/R3 in task-1-review.md. The original report and all original logs above are retained.
current source state: all product and test writes stopped after round 1; no commit, stage reset, service operation, full suite, build or real AI call.

This section supersedes the original FlowPreview field list where it omitted the complete start context.

### R1 — production learning-design reference capture

AiLearningDesignGenerator.generate now creates capturedInput = structuredClone(input) before the first await. Request compilation and the existing shared materializeLearningDesign helper both receive that same capturedInput and captured PromptSnapshot. The helper remains the only production/flow learning-design materializer; schema/wrapper rejection and actual source-label backfill remain unchanged.

The new regression deliberately pauses each of recordUse and gateway.complete, then changes caller userBrief, reference label and reference content. In both cases the real request and result keep ORIGINAL_REFERENCE, there is one provider call, and result sourceLabels never become MUTATED_AFTER_CALL. This closes the observable production semantics regression.

The touched helper body and source-capture code were formatted for readable statements; an unused z import was removed. No other generator behavior or prompt content was changed.

### R2 — complete example/custom HTTP round-trip

FlowPreview now has the additive, required typed field:

startContext: unknown

It is the complete validated prepared.context cloned for the HTTP response. The unknown value is the actual legal node input object for JSON editing, rather than a partial transfer-source object. Editor and assessment examples include their complete originalRequest plus draft/edited payload. Custom previews return their validated cloned start context as well.

processedSeed keeps its existing meaning and values: the transfer interpreter result array, with actual available sources and deferred unknown generated dependencies. It was not repurposed or wrapped. No generated upstream context is invented, and callers can copy response.startContext into FlowPreviewInput.startContext while switching contextSource to custom.

Current locked FlowPreview fields are:

flowKind, startNodeId, promptHash, transferHash, contextSource, steps, edges, maxAICalls, minAICalls, versionCount, slotCount, selections, startContext, processedSeed, warnings.

All other DTO/service/routes from the original report remain unchanged.

The added HTTP test runs every legal branch/start (six adaptive, three compat) in both accepted and development profiles: 18 round-trips. Each example preview exposes the complete context, the copied custom preview returns HTTP 200 and equivalent context/transfer results/hashes/call limits, editor/assessment original requests are retained, provider count stays zero, and the runtime root stays empty.

### R3 — identity-free compat contract binding

The design equality rule now has a small typed DesignBindingContext helper independent of adaptive identity. Adaptive context validation calls that same helper alongside its existing identity/plan checks. Preparation also applies it to the ordinary identity-free VersionGenerationContext. Compat is not required to fabricate adaptive IDs.

A real custom version-content context with no identity and two different schema-valid designs is rejected by both POST /flow-preview and POST /flows with HTTP 400 INVALID_FLOW_CONTEXT and a startContext.learningDesign field path. There are no reservations or provider calls. A matching identity-free context still previews successfully and completes with exactly one recorded version-content call.

Touched cross-field validation was expanded into separate readable checks without a broad reformat/refactor of the runner.

### Scoped minor detail fix

An intentionally skipped step without an artifact now returns 404 FLOW_STEP_NOT_READY with its exact stored reason, as pending/seeded no-output steps do. It no longer reports RECOVERY_REQUIRED for an intentional absence. The new test checks all three skipped assessment-related steps and their reasons. Executed/committed artifact corruption still follows the existing fail-closed checks.

### Changed files in round 1

- src/modules/syllabus/ai-learning-design-generator.ts
- src/shared/prompt-flow-contracts.ts
- src/modules/prompts/prompt-flow-service.ts
- src/modules/prompts/prompt-flow-input.ts
- src/modules/prompts/prompt-flow-store.ts
- tests/prompts/prompt-flow-review-fixes.test.ts (new)

Root's staged baseline was left intact. The round 1 fix packet remains unstaged for root to stage/re-review. No frontend product file changed.

### Actual RED / GREEN / typecheck

RED command:

pnpm exec vitest run tests/prompts/prompt-flow-review-fixes.test.ts --maxWorkers=2

task-1-fix-1-red.txt: exit 1; 23 executed tests, 22 failed and 1 passed. This reproduces both await-source drifts, all 18 missing-context HTTP round-trips, identity-free compat conflict acceptance and the skipped-artifact wrong error. The identity-free matching success case was already passing.

After the focused fixes, the same test file passed all 23 tests (exit 0).

Final focused command:

pnpm exec vitest run tests/prompts tests/generation/oneshot-prompt-contract.test.ts tests/acceptance/prompt-workbench.test.ts tests/syllabus/contract-generator.test.ts tests/syllabus/learning-design-generator.test.ts tests/syllabus/outline-generator.test.ts tests/adaptive/adaptive-provider.test.ts tests/adaptive/adaptive-assessment-review.test.ts tests/adaptive/adaptive-normalization.test.ts tests/web/PromptWorkbenchPage.test.tsx --maxWorkers=2

task-1-fix-1-green.txt: exit 0; 22 files / 304 tests passed; 28.65 seconds. This includes 85 flow tests (62 original plus 23 review-fix regressions), the original exact compiler golden/independent-node tests, the production adapter/call-budget/normalization regressions, and the existing scoped web mock regression.

pnpm typecheck

task-1-fix-1-typecheck.txt: exit 0; both application and server tsc commands pass.

git -c safe.directory=C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack diff --check

exit 0. New regression file and touched files have a single final newline. No behavior changed after these checks.

Remaining gate: independent re-review of the exact fix packet and updated contract. Original software-only/semantic-not-run, single-writer, and Task 2/root browser/build/deployment limitations remain in effect.
