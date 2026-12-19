import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import type { FlowPreviewInput,FlowSelections,FlowSeedHistory } from "../../shared/prompt-flow-contracts.js";
import type { PromptSnapshot } from "./prompt-bundle.js";
import { createPromptSnapshot,contentHash } from "./prompt-bundle.js";
import { examplePromptContext } from "./prompt-examples.js";
import { compilePromptRequest } from "./prompt-compiler.js";
import { validateCustomPromptContext } from "./prompt-custom-context.js";
import { FLOW_ALLOWED_STARTS,FLOW_REGISTRY,FLOW_WORKFLOW_VERSION } from "./prompt-flow-registry.js";
import { validateFlowTransferBundle,processFlowTransfer,selectFlowItem,flowSeedHistorySchema } from "./prompt-flow-transfers.js";
import { PromptWorkbenchError } from "./prompt-store.js";
import { needsAssessmentReview } from "../adaptive/ai-adaptive-generator.js";
import { validatePlan } from "../adaptive/adaptive-quality-gate.js";
import { runIdentitySchema,versionTeachingPlanSchema,runIdSchema } from "../../shared/adaptive-contracts.js";
import { activitySchema,questionSchema } from "../../shared/version-contracts.js";
import { contractRevisionIdSchema } from "../syllabus/syllabus-schema.js";
export const flowPreviewInputSchema=z.object({sourceRef:z.string().regex(/^source-[0-9a-f]{64}$/).optional(),flowKind:z.enum(["adaptive-activity","compat-version"]),startNodeId:z.string(),promptBundle:z.unknown(),transferBundle:z.unknown(),contextSource:z.enum(["example","custom"]),startContext:z.unknown().optional(),seedHistory:flowSeedHistorySchema.optional(),continuationMode:z.enum(["first-slot-only","independent-seed"])}).strict();
export interface PreparedFlow {input:FlowPreviewInput;prompt:PromptSnapshot;transferHash:string;context:any;seed:{userBrief:string;references:unknown[]};seedHistory:FlowSeedHistory;seedHistorySource:"provided"|"start-context"|"empty";selections:FlowSelections;startIndex:number;minAICalls:number;maxAICalls:number;warnings:string[];workflowVersion:string;gateVersions:string[];}
function invalid(message:string):never{throw new PromptWorkbenchError(400,"INVALID_FLOW_CONTEXT",message);}
function check(schema:z.ZodType,value:unknown,path:string):void {const r=schema.safeParse(value);if(!r.success)invalid(r.error.issues.map(i=>path+"."+i.path.join(".")+": "+i.message).join("; "));}
export function flowExample(nodeId:FlowPreviewInput["startNodeId"],snapshot:PromptSnapshot):any {
 if(nodeId==="activity-editor"||nodeId==="activity-assessment"){const ctx=flowExample("activity-draft",snapshot);if(nodeId==="activity-assessment"){ctx.learningDesign.courseMode="traditional-symbolic-learning";ctx.learningDesign.competencyGoal="能解释分类编码关系";ctx.learningDesign.competencyVerbs=["解释"];ctx.blueprint.learningGoal=ctx.learningDesign.competencyGoal;ctx.slot.goal=ctx.blueprint.learningGoal;ctx.slot.requiredCoverage=[ctx.slot.goal];ctx.plan.requiredCoverage=[ctx.slot.goal];}
  const example:any=examplePromptContext("activity-editor",snapshot);const draft=example.draft;draft.activity.id=ctx.slot.slotId;draft.coveredGoals=ctx.slot.requiredCoverage;draft.activity.contentBlocks[0].paragraphs.push(...ctx.slot.requiredSections);
  return {originalRequest:compilePromptRequest("activity-draft",ctx,snapshot),...(nodeId==="activity-editor"?{draft}:{edited:draft})};
 }
 const context:any=structuredClone(examplePromptContext(nodeId,snapshot));
 if(nodeId==="course-contract"){context.courseId="flow-example";context.seed.source="user";}
 if(context.identity){context.identity.courseId="flow-example";context.identity.syllabusRevisionId="syl-flowexample";context.contractRevisionId="ctr-flowexample";}
 if(context.plan){context.runId="run-0000000000000001";context.plan.planId="plan-0000000000000001";context.plan.identity=structuredClone(context.identity);}
 return context;
}
interface DesignBindingContext {
 learningDesign: unknown;
 teachingNorms: { learningDesign: unknown };
}
function checkFlowDesignBinding(context: DesignBindingContext, path: string): void {
 if (!isDeepStrictEqual(context.learningDesign, context.teachingNorms.learningDesign)) {
  invalid(path + ".learningDesign: must equal teachingNorms.learningDesign");
 }
}
export function checkFlowActivityContext(
 context: any,
 path = "startContext",
 continuationMode: FlowPreviewInput["continuationMode"] = "first-slot-only"
): void {
 check(runIdentitySchema, context.identity, path + ".identity");
 check(contractRevisionIdSchema, context.contractRevisionId, path + ".contractRevisionId");
 if (context.identity.blueprintId !== context.blueprint.id) {
  invalid(path + ".identity.blueprintId: must equal blueprint.id");
 }
 checkFlowDesignBinding(context, path);
 if (!context.plan) return;

 check(versionTeachingPlanSchema, context.plan, path + ".plan");
 check(runIdSchema, context.runId, path + ".runId");
 if (!isDeepStrictEqual(context.plan.identity, context.identity)) {
  invalid(path + ".plan.identity: must equal context.identity");
 }
 const planSlot = context.plan.slots.find((slot: { slotId: string }) => slot.slotId === context.slot.slotId);
 if (!isDeepStrictEqual(context.slot, planSlot)) {
  invalid(path + ".slot: must equal the actual complete plan slot");
 }
 const gate = validatePlan(context, {
  slots: context.plan.slots,
  requiredCoverage: context.plan.requiredCoverage
 });
 if (!gate.ok) invalid(path + ".plan: " + gate.issues.join("; "));
 if (context.evidenceState !== "unknown" || context.evidence.length !== 0) {
  invalid(path + ".evidenceState/evidence: first release requires unknown and empty evidence");
 }
 if (context.slot.order > 0 && context.slot.dependsOn.length > 0 && continuationMode !== "independent-seed") {
  invalid(path + ".slot: dependent later slot requires independent-seed");
 }
}
export function prepareFlow(value:FlowPreviewInput):PreparedFlow {
 const copied=structuredClone(value);const parsed=flowPreviewInputSchema.safeParse(copied);if(!parsed.success)invalid(parsed.error.issues.map(i=>i.path.join(".")+": "+i.message).join("; "));
 const input=copied;const starts=FLOW_ALLOWED_STARTS[input.flowKind];if(!starts.includes(input.startNodeId))invalid("startNodeId: not a permitted start for flowKind");
 if(input.contextSource==="custom"&&!Object.hasOwn(input,"startContext"))invalid("startContext: required for custom");
 if(input.contextSource==="example"&&Object.hasOwn(input,"startContext"))invalid("startContext: example cannot include custom context");
 let prompt:PromptSnapshot;try{prompt=createPromptSnapshot(input.promptBundle);}catch(e){invalid("promptBundle: "+(e as Error).message);}
 input.transferBundle=validateFlowTransferBundle(input.transferBundle);
 const context:any=input.contextSource==="example"?flowExample(input.startNodeId,prompt):structuredClone(input.startContext);
 try{validateCustomPromptContext(input.startNodeId,context);}catch(e){invalid((e as Error).message);}
 if(context.originalRequest)check(z.object({system:z.string().min(1),user:z.string().min(1),providerThinking:z.boolean().optional()}).strict(),context.originalRequest,"startContext.originalRequest");
 if(input.startNodeId==="activity-assessment")check(z.object({activity:activitySchema,questions:z.array(questionSchema).max(500),coveredGoals:z.array(z.string().min(1)),teachingSummary:z.string().trim().min(1).max(20000)}).strict(),context.edited,"startContext.edited");
 if(input.startNodeId==="course-outline"&&context.approvedContract&&context.contract&&!isDeepStrictEqual(context.approvedContract,context.contract))invalid("startContext.contract: conflicts with approvedContract");
 const activity = context.originalRequest ? JSON.parse(context.originalRequest.user) : context;
 const contextPath = context.originalRequest ? "startContext.originalRequest.user" : "startContext";
 if (activity.identity) {
  checkFlowActivityContext(activity, contextPath, input.continuationMode);
 } else if (activity.learningDesign !== undefined && activity.teachingNorms?.learningDesign !== undefined) {
  // Compat VersionGenerationContext carries no adaptive identity.
  checkFlowDesignBinding(activity, contextPath);
 }
 if(input.startNodeId==="activity-assessment"&&!needsAssessmentReview(context.originalRequest))invalid("startContext.originalRequest: assessment condition is false");
 const history:FlowSeedHistory={previousSummaries:structuredClone(activity.previousSummaries??[]),history:structuredClone(activity.history??[])};
 if(input.seedHistory){if(activity.previousSummaries!==undefined&&!isDeepStrictEqual(history.previousSummaries,input.seedHistory.previousSummaries))invalid("seedHistory.previousSummaries: conflicts with startContext");if(activity.history!==undefined&&!isDeepStrictEqual(history.history,input.seedHistory.history))invalid("seedHistory.history: conflicts with startContext");Object.assign(history,structuredClone(input.seedHistory));}
 check(flowSeedHistorySchema,history,"seedHistory");
 const versionSelector=(input.transferBundle.steps["version-select"].safeOps[0] as any).selector;
 const slotSelector=(input.transferBundle.steps["slot-select"].safeOps[0] as any).selector;
 const source=input.contextSource==="example"?"example-seed":"custom-seed";
 const selections:FlowSelections={version:{requested:versionSelector,id:null,index:null,total:null,source},slot:{requested:slotSelector,id:null,index:null,total:null,source},continuationMode:input.continuationMode};
 if(activity.blueprint){const selected=selectFlowItem([activity.blueprint],versionSelector);selections.version={...selections.version,id:selected.item.id,index:selected.index,total:1};}
 if(activity.plan){const selected=selectFlowItem(activity.plan.slots,slotSelector);if(!isDeepStrictEqual(selected.item,activity.slot))invalid("startContext.slot: does not equal configured selected slot");selections.slot={...selections.slot,id:(selected.item as any).slotId,index:selected.index,total:activity.plan.slots.length};}
 const seed={userBrief:context.seed?.seed??context.userBrief??activity.learningDesign?.competencyGoal??"",references:structuredClone(context.seed?.references??context.references??[])};
 const steps=FLOW_REGISTRY[input.flowKind].steps,startIndex=steps.findIndex(s=>s.nodeId===input.startNodeId&&s.kind==="ai");
 const possible=steps.slice(startIndex).filter(s=>s.kind==="ai").length;
 const knownReview=activity.plan?needsAssessmentReview(context.originalRequest??compilePromptRequest("activity-draft",activity,prompt)):null;
 const maxAICalls=input.flowKind==="compat-version"?possible:knownReview===false?possible-1:possible;
 const minAICalls=input.flowKind==="compat-version"?possible:knownReview===true||input.startNodeId==="activity-assessment"?possible:possible-1;
 const warnings=["证据未知；未读取正式学员历史；semantic not-run","局部门范围："+(input.flowKind==="adaptive-activity"?"单 Activity，未核验已发布历史":"兼容整版生成")];
 if(startIndex>0)warnings.push("前置结构来自"+(input.contextSource==="example"?"原创流程示例":"显式用户 seed")+"，不是本次 AI 上游结果");
 if(input.continuationMode==="independent-seed")warnings.push("孤立生成此槽；前置学习未发生，证据未知");
 return {input,prompt,transferHash:contentHash(input.transferBundle),context,seed,seedHistory:history,seedHistorySource:input.seedHistory?"provided":history.previousSummaries.length||history.history.length?"start-context":"empty",selections,startIndex,minAICalls,maxAICalls,warnings,workflowVersion:FLOW_WORKFLOW_VERSION,gateVersions:["adaptive-activity-v1","sb-mvp-1"]};
}
export function previewTransfers(prepared:PreparedFlow):unknown {
 const ctx=prepared.context.originalRequest?JSON.parse(prepared.context.originalRequest.user):prepared.context;
 const sources={seed:prepared.seed,seedHistory:prepared.seedHistory,seedHistorySource:prepared.seedHistorySource,contract:prepared.context.approvedContract??prepared.context.contract??ctx.learningDesign,plan:ctx.plan};
 return Object.keys(prepared.input.transferBundle.steps).map(id=>processFlowTransfer(id as any,prepared.input.transferBundle,sources,true));
}
