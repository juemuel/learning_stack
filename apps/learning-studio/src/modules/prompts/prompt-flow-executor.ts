import { randomUUID } from "node:crypto";
import type { AIGateway,AIGatewayRequest,AIGatewayOptions } from "../ai/ai-gateway.js";
import type { FlowRun,FlowStepDetail,FlowStepRecord,FlowStepTemplate,FlowTransition } from "../../shared/prompt-flow-contracts.js";
import type { ActivityContext,PlanContext } from "../adaptive/adaptive-generator.js";
import { parseAdaptiveJson,needsAssessmentReview,conservedAssessmentFinal,normalizeActivityOutput } from "../adaptive/ai-adaptive-generator.js";
import { materializeContractDraft } from "../syllabus/ai-contract-generator.js";
import { materializeLearningDesign } from "../syllabus/ai-learning-design-generator.js";
import { checkOutlineDraft } from "../syllabus/ai-outline-generator.js";
import { materializeVersionPayload } from "../generation/oneshot-version-generator.js";
import { runContractQualityGate } from "../syllabus/contract-quality-gate.js";
import { runLearningDesignQualityGate } from "../syllabus/learning-design-quality-gate.js";
import { runQualityGate } from "../generation/quality-gate.js";
import { validatePlan,validateActivity,remainingLoadBudget } from "../adaptive/adaptive-quality-gate.js";
import { versionTeachingPlanSchema } from "../../shared/adaptive-contracts.js";
import { contentHash } from "./prompt-bundle.js";
import { requestHash,rawHash } from "./prompt-store.js";
import { compilePromptRequest } from "./prompt-compiler.js";
import { FLOW_REGISTRY } from "./prompt-flow-registry.js";
import { processFlowTransfer } from "./prompt-flow-transfers.js";
import { checkFlowActivityContext,type PreparedFlow } from "./prompt-flow-input.js";
import { PromptFlowStore } from "./prompt-flow-store.js";
interface Result {output:unknown;gate?:any;normalization?:unknown[];issues?:string[];failure?:string;}
interface State {context:any;contract:any;outlineInput:any;outline:any;planContext:PlanContext|null;plan:any;activityContext:ActivityContext|null;originalRequest:AIGatewayRequest|null;draft:unknown;edited:unknown;final:unknown;raw:string;decoded:unknown;review:boolean;diagnostics:any;}
export function initialFlowRun(flowId:string,p:PreparedFlow,model:string|null,executionHash:string):FlowRun {
 return {flowId,flowKind:p.input.flowKind,startNodeId:p.input.startNodeId,status:"queued",promptHash:p.prompt.bundleHash,transferHash:p.transferHash,executionHash,model,activeStepId:null,activeEdgeId:null,revision:0,maxAICalls:p.maxAICalls,actualAICalls:0,
 steps:FLOW_REGISTRY[p.input.flowKind].steps.map((s,i)=>({stepId:flowId+"-step-"+String(i).padStart(3,"0"),templateStepId:s.templateStepId,kind:s.kind,nodeId:s.nodeId,operationId:s.operationId,status:i<p.startIndex?"seeded":"pending",reason:i<p.startIndex?"前置结构来自显式 "+p.input.contextSource+" seed；本次未调用 AI":null,startedAt:null,finishedAt:null,durationMilliseconds:null,callStarted:null,inputHash:null,outputHash:null,requestHash:null,responseHash:null,artifactAvailable:false,issues:[]})),
 transitions:[],contextSource:p.input.contextSource,selections:structuredClone(p.selections),startedAt:null,finishedAt:null,durationMilliseconds:null,validation:{scope:p.input.flowKind==="adaptive-activity"?"single-activity":"one-version",structural:"not-run",deterministic:"not-run",semantic:"not-run",issues:[],gateVersion:null,checkedAt:null},error:null};
}
export class FlowExecutor {
 private readonly state:State;
 constructor(private readonly store:PromptFlowStore,private readonly gateway:AIGateway,private readonly p:PreparedFlow,private readonly run:FlowRun,private readonly options:AIGatewayOptions={}){
 const context=structuredClone(p.context),activity=context.originalRequest?JSON.parse(context.originalRequest.user):context;
 this.state={context,contract:context.approvedContract??context.contract??activity.learningDesign??null,outlineInput:p.input.startNodeId==="course-outline"?context:null,outline:null,planContext:activity.identity?activity:null,plan:activity.plan??null,activityContext:activity.plan?activity:null,originalRequest:context.originalRequest??null,draft:context.draft??null,edited:context.edited??null,final:null,raw:"",decoded:null,review:false,diagnostics:context.draftDiagnostics};
 }
 private async call(request:AIGatewayRequest):Promise<string>{
  const signal=this.options.signal;if(signal?.aborted)throw new Error('流程已取消');
  if(!signal)return this.gateway.complete(request,this.options);
  return new Promise((resolve,reject)=>{
   const abort=()=>reject(new Error('流程已取消'));
   signal.addEventListener('abort',abort,{once:true});
   this.gateway.complete(request,this.options).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
 }
 private async checkpoint():Promise<void>{this.run.revision++;await this.store.write(this.run);}
 private async transition(index:number,status:FlowTransition["status"],reason:string|null=null):Promise<void>{
 if(index===0)return;const before=this.run.steps[index-1]!,after=this.run.steps[index]!,edgeId=before.templateStepId+"->"+after.templateStepId;
 const event:FlowTransition={eventId:randomUUID(),seq:this.run.transitions.length+1,edgeId,fromStepId:before.stepId,toStepId:after.stepId,status,at:new Date().toISOString(),reason};
 await this.store.event(this.run.flowId,event);this.run.transitions.push(event);this.run.activeEdgeId=status==="entered"?edgeId:null;await this.checkpoint();
 }
 private aiContext(template:FlowStepTemplate):unknown {
 const s=this.state;switch(template.nodeId){
 case "course-contract":case "learning-design":return s.context;
 case "course-outline":return s.outlineInput;
 case "activity-plan":case "version-content":return s.planContext??s.context;
 case "activity-draft":return s.activityContext;
 case "activity-editor":return {originalRequest:s.originalRequest,draft:s.draft,...(this.p.prompt.bundle.baseProfile==="development"&&s.diagnostics?{draftDiagnostics:s.diagnostics}:{})};
 case "activity-assessment":return {originalRequest:s.originalRequest,edited:s.edited};
 default:throw new Error("AI node is outside fixed flow registry");
 }}
 private processInput(id:string):unknown {const s=this.state;if(id.startsWith("decode:"))return {raw:s.raw};switch(id){
 case "contract-materialize-and-gate":case "learning-design-materialize":return {decoded:s.decoded,context:s.context,promptHash:this.p.prompt.bundleHash};
 case "outline-input-transfer":return {seed:this.p.seed,contract:s.contract,seedHistory:this.p.seedHistory,seedHistorySource:this.p.seedHistorySource};
 case "outline-check":return {decoded:s.decoded,contract:s.contract};
 case "version-select":return {outline:s.outline};
 case "plan-context-transfer":return {seedHistory:this.p.seedHistory,seedHistorySource:this.p.seedHistorySource,outline:s.outline,blueprint:s.planContext?.blueprint};
 case "plan-gate":return {context:s.planContext,output:s.decoded};
 case "slot-select":return {plan:s.plan};
 case "activity-context-transfer":return {seedHistory:this.p.seedHistory,seedHistorySource:this.p.seedHistorySource,context:s.planContext,plan:s.plan,slot:s.activityContext?.slot};
 case "draft-diagnostics":return {context:s.activityContext,draft:s.decoded};
 case "assessment-condition":return {originalRequest:s.originalRequest};
 case "assessment-conservation":return {edited:s.edited,final:s.decoded};
 case "activity-normalize":return {payload:s.final};
 case "activity-final-gate":return {context:s.activityContext,payload:s.final,published:[],semanticReviewer:null};
 case "compat-payload-and-gate":return {context:s.planContext??s.context,decoded:s.decoded};
 default:throw new Error("Unknown fixed processing operation");
 }}
 private gateResult(output:unknown,gate:any):Result{return {output,gate,issues:gate.ok?[]:gate.issues,failure:gate.ok?undefined:gate.issues.join("; ")};}
 private async process(id:string,input:any):Promise<Result> {
 const s=this.state,p=this.p;
 if(id.startsWith("decode:")){s.decoded=parseAdaptiveJson(s.raw);if(id==="decode:activity-editor")s.edited=s.decoded;return {output:s.decoded};}
 switch(id){
 case "contract-materialize-and-gate":{const draft=materializeContractDraft(s.decoded,s.context);const gate=runContractQualityGate({draft});s.contract=draft.contract;return {...this.gateResult(draft,gate),normalization:draft.evidencePathNormalization??[]};}
 case "learning-design-materialize":s.contract=materializeLearningDesign(s.decoded,s.context,p.prompt);return {output:s.contract};
 case "outline-input-transfer":{const result=processFlowTransfer(id,p.input.transferBundle,input),mapped=result.output as any;s.outlineInput={...mapped,base:null,approvedContract:s.contract};return {output:{...result,outlineInput:s.outlineInput}};}
 case "outline-check":{s.outline=checkOutlineDraft(s.decoded,s.contract);const gate=runLearningDesignQualityGate({learningDesign:s.contract,teachingNorms:s.outline.teachingNorms,blueprints:s.outline.versionBlueprints});return this.gateResult(s.outline,gate);}
 case "version-select":{const result=processFlowTransfer(id,p.input.transferBundle,input),out=result.output as any;const blueprint=out.selected;
  this.run.selections.version={...this.run.selections.version,id:blueprint.id,index:out.index,total:out.total,source:"generated"};
  s.planContext={identity:{courseId:"flow-trial",syllabusRevisionId:"syl-flowtrial",blueprintId:blueprint.id,learnerId:"default"},contractRevisionId:"ctr-flowtrial",learningDesign:s.contract,teachingNorms:s.outline.teachingNorms,blueprint,previousSummaries:[]};return {output:result};}
 case "plan-context-transfer":{const result=processFlowTransfer(id,p.input.transferBundle,{...input,seedHistory:p.seedHistory,seedHistorySource:p.seedHistorySource}),mapped=result.output as any;s.planContext={...s.planContext!,previousSummaries:mapped.previousSummaries};return {output:{...result,context:s.planContext}};}
 case "plan-gate":{const gate=validatePlan(s.planContext!,s.decoded);if(!gate.ok)return this.gateResult(s.decoded,gate);
  s.plan=versionTeachingPlanSchema.parse({...gate.value,planId:"plan-"+contentHash(this.run.flowId).slice(0,16),identity:s.planContext!.identity,inputHash:contentHash(s.planContext),generatedAt:new Date().toISOString()});return this.gateResult(s.plan,gate);}
 case "slot-select":{const result=processFlowTransfer(id,p.input.transferBundle,input),out=result.output as any,slot=out.selected;
  if(slot.order>0&&slot.dependsOn.length&&p.input.continuationMode!=="independent-seed")throw new Error("Dependent later slot requires explicit independent-seed; prerequisite learning has not occurred");
  this.run.selections.slot={...this.run.selections.slot,id:slot.slotId,index:out.index,total:out.total,source:"generated"};
  s.activityContext={...s.planContext!,runId:"run-"+contentHash(this.run.flowId).slice(0,16),plan:s.plan,slot,history:[],evidence:[],evidenceState:"unknown",remainingLoadBudget:remainingLoadBudget(s.planContext!,[],s.plan.slots.length-slot.order-1)};return {output:result};}
 case "activity-context-transfer":{const result=processFlowTransfer(id,p.input.transferBundle,input),mapped=result.output as any;s.activityContext={...s.activityContext!,history:mapped.history};checkFlowActivityContext(s.activityContext,"generated.activityContext",p.input.continuationMode);return {output:{...result,context:s.activityContext}};}
 case "draft-diagnostics":{if(!s.decoded||typeof s.decoded!=="object"||Array.isArray(s.decoded)||Object.keys(s.decoded).length===0)throw new Error("Draft must be a nonempty repairable object");
  s.draft=s.decoded;const gate=p.prompt.bundle.baseProfile==="development"?await validateActivity(s.activityContext!,s.draft,{published:[],semanticReviewer:null}):null;
  s.diagnostics=gate===null?undefined:{scope:"local-structure-only",semantic:"not-run",publishedSnapshotsChecked:0,ok:gate.ok,...(gate.ok?{}:{errorCode:gate.errorCode,issues:gate.issues})};
  return {output:{draft:s.draft,diagnostics:s.diagnostics??null,warning:gate&&!gate.ok?"发现问题，交编辑器修复；教材尚未合格":null},gate,issues:gate&&!gate.ok?gate.issues:[]};}
 case "assessment-condition":s.review=needsAssessmentReview(s.originalRequest!);s.final=s.edited;return {output:{required:s.review,reason:s.review?"正式固定符号复核条件成立":"固定复核条件不成立；无需 assessment AI"}};
 case "assessment-conservation":conservedAssessmentFinal(s.edited,s.decoded);s.final=s.decoded;return {output:s.final};
 case "activity-normalize":{if(p.input.startNodeId==="activity-assessment")s.final=s.decoded;const normalized=normalizeActivityOutput(s.final);s.final=normalized.payload;return {output:normalized.payload,normalization:normalized.changes};}
 case "activity-final-gate":{const gate=await validateActivity(s.activityContext!,s.final,{published:[],semanticReviewer:null});this.run.validation={...this.run.validation,structural:gate.ok?"passed":gate.errorCode==="SCHEMA_FAILED"?"failed":"passed",deterministic:gate.ok?"passed":"failed",issues:gate.ok?[]:gate.issues,gateVersion:gate.ok?gate.gateVersion:"adaptive-activity-v1",checkedAt:gate.ok?gate.checkedAt:new Date().toISOString()};return this.gateResult(s.final,gate);}
 case "compat-payload-and-gate":{const payload=materializeVersionPayload(s.decoded),context=s.planContext??s.context;const gate=runQualityGate({...payload,blueprint:context.blueprint,teachingNorms:context.teachingNorms,learningDesign:context.learningDesign});this.run.validation={...this.run.validation,structural:gate.ok?"passed":gate.errorCode==="SCHEMA_FAILED"?"failed":"passed",deterministic:gate.ok?"passed":"failed",issues:gate.ok?[]:gate.issues,gateVersion:gate.gateVersion,checkedAt:gate.ok?gate.checkedAt:new Date().toISOString()};return this.gateResult(payload,gate);}
 default:throw new Error("Unknown processing operation");
 }}
 async execute():Promise<void>{
 const began=Date.now();this.run.status="running";this.run.startedAt=new Date(began).toISOString();
 try{await this.checkpoint();const templates=FLOW_REGISTRY[this.p.input.flowKind].steps;
 for(let index=this.p.startIndex;index<templates.length;index++){const template=templates[index]!,record=this.run.steps[index]!;
  if(this.options.signal?.aborted)throw new Error('流程已取消');
  if(this.p.input.startNodeId!=="activity-assessment"&&!this.state.review&&["ai:activity-assessment","decode:activity-assessment","assessment-conservation"].includes(template.templateStepId)){
   record.status="skipped";record.reason="固定复核条件不成立；没有 AI 调用";await this.transition(index,"skipped",record.reason);continue;
  }
  await this.transition(index,"entered");const started=Date.now(),input=structuredClone(template.kind==="ai"?this.aiContext(template):this.processInput(template.templateStepId));
  record.status="running";record.startedAt=new Date(started).toISOString();record.inputHash=contentHash(input);this.run.activeStepId=record.stepId;
  const detail:FlowStepDetail={flowId:this.run.flowId,stepId:record.stepId,record:structuredClone(record),input,output:null,request:null,raw:null,callStarted:null,inputHash:record.inputHash,outputHash:null,requestHash:null,responseHash:null,normalization:[],gate:null};
  await this.store.writeDetail(detail);await this.checkpoint();
  let result:Result;
  try{if(template.kind==="ai"){const request=compilePromptRequest(template.nodeId!,input,this.p.prompt);
   if(template.nodeId==="activity-draft")this.state.originalRequest=structuredClone(request);
   const at=new Date().toISOString(),hash=requestHash(request);detail.request=request;detail.requestHash=hash;record.requestHash=hash;detail.record=structuredClone(record);await this.store.writeDetail(detail);await this.checkpoint();
   await this.store.callStarted(this.run.flowId,record.stepId,request,hash,at);detail.callStarted=at;record.callStarted=at;detail.record=structuredClone(record);await this.store.writeDetail(detail);this.run.actualAICalls++;await this.checkpoint();
   const raw=await this.call(structuredClone(request));if(this.options.signal?.aborted)throw new Error('流程已取消');await this.store.raw(this.run.flowId,record.stepId,raw);this.state.raw=raw;detail.raw=raw;detail.responseHash=rawHash(raw);record.responseHash=detail.responseHash;result={output:raw};
  }else result=await this.process(template.templateStepId,input);
  detail.output=result.output;detail.outputHash=contentHash(result.output);detail.normalization=result.normalization??[];detail.gate=result.gate??null;
  record.outputHash=detail.outputHash;record.issues=result.issues??[];record.status=result.failure?"failed":"succeeded";record.reason=result.failure??null;record.finishedAt=new Date().toISOString();record.durationMilliseconds=Date.now()-started;record.artifactAvailable=true;detail.record=structuredClone(record);
  await this.store.writeDetail(detail);await this.checkpoint();if(result.failure)throw new Error(result.failure);
  await this.transition(index,"completed");this.run.activeStepId=null;await this.checkpoint();
  }catch(error){record.status="failed";record.reason=(error as Error).message;record.issues=record.issues.length?record.issues:[record.reason];record.finishedAt=new Date().toISOString();record.durationMilliseconds=Date.now()-started;detail.record=structuredClone(record);await this.store.writeDetail(detail);await this.checkpoint();throw error;}
 }
 if(this.options.signal?.aborted)throw new Error('流程已取消');
 this.run.status="succeeded";this.run.activeStepId=null;this.run.activeEdgeId=null;this.run.finishedAt=new Date().toISOString();this.run.durationMilliseconds=Date.now()-began;await this.checkpoint();
 if(this.options.signal?.aborted)throw new Error('流程已取消');
 }catch(error){const cancelled=this.options.signal?.aborted;const message=cancelled?'用户取消执行':(error as Error).message;this.run.status=cancelled?'interrupted':"failed";this.run.error={code:cancelled?'FLOW_CANCELLED':"FLOW_EXECUTION_FAILED",stepId:this.run.activeStepId,message};this.run.activeStepId=null;this.run.activeEdgeId=null;this.run.finishedAt=new Date().toISOString();this.run.durationMilliseconds=Date.now()-began;await this.checkpoint();}
 }
}
