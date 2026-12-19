import { readFile,readdir,mkdir,writeFile,unlink,link } from "node:fs/promises";
import { join,resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { FlowRun,FlowStepDetail,FlowTransition } from "../../shared/prompt-flow-contracts.js";
import { contentHash,createPromptSnapshot } from "./prompt-bundle.js";
import { rawHash,requestHash,atomicPromptWrite,PromptWorkbenchError } from "./prompt-store.js";
import { optionalFlowJson,publishImmutableFlowJson } from "./prompt-flow-transfer-config.js";
import { validateFlowTransferBundle } from "./prompt-flow-transfers.js";
import {aiStreamProgressSchema,type AIStreamProgress} from '../../shared/ai-stream-progress.js';
import type { PreparedFlow } from "./prompt-flow-input.js";
const flowPattern=/^flow-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export interface FlowSnapshot {payloadHash:string;prepared:PreparedFlow;executionHash:string;}
function recovery(message:string):never{throw new PromptWorkbenchError(409,"RECOVERY_REQUIRED",message);}

// Shared across store instances, including the library's independent read-only store.
// A reader never observes this process's in-flight mutable ledger replacement.
const ledgerOperations=new Map<string,Promise<void>>();
async function withLedger<T>(file:string,action:()=>Promise<T>):Promise<T>{
 const absolute=resolve(file),key=process.platform==="win32"?absolute.toLowerCase():absolute;
 const previous=ledgerOperations.get(key)??Promise.resolve();
 const operation=previous.then(action,action),tail=operation.then(()=>{},()=>{});
 ledgerOperations.set(key,tail);
 try{return await operation;}finally{if(ledgerOperations.get(key)===tail)ledgerOperations.delete(key);}
}
export class PromptFlowStore {
 private tail:Promise<unknown>=Promise.resolve();
 constructor(readonly root:string){}
 async locked<T>(fn:()=>Promise<T>):Promise<T>{const result=this.tail.then(fn,fn);this.tail=result.then(()=>{},()=>{});return result;}
 dir(flowId:string):string {if(!flowPattern.test(flowId))throw new PromptWorkbenchError(404,"FLOW_NOT_FOUND");return join(this.root,flowId);}
 private stepFile(flowId:string,stepId:string):string {if(!new RegExp("^"+flowId+"-step-[0-9]{3}$").test(stepId))throw new PromptWorkbenchError(404,"FLOW_STEP_NOT_FOUND");return join(this.dir(flowId),"steps",stepId+".json");}
 async reserve(key:string,snapshot:FlowSnapshot,run:FlowRun,provider:boolean):Promise<{run:FlowRun;created:boolean}>{return this.locked(async()=>{const reservationFile=join(this.root,"reservations",rawHash(key)+".json"),old=await optionalFlowJson<{flowId:string;payloadHash:string}>(reservationFile);
 if(old){if(old.payloadHash!==snapshot.payloadHash)throw new PromptWorkbenchError(409,"FLOW_KEY_REUSED");return {run:await this.read(old.flowId),created:false};}
 if(!provider)throw new PromptWorkbenchError(503,"AI_UNAVAILABLE","No AI provider configured");
 await publishImmutableFlowJson(join(this.dir(run.flowId),"snapshot.json"),snapshot);await this.write(run);
 await publishImmutableFlowJson(reservationFile,{flowId:run.flowId,payloadHash:snapshot.payloadHash});return {run,created:true};});}
 async snapshot(id:string):Promise<FlowSnapshot>{const s=await optionalFlowJson<FlowSnapshot>(join(this.dir(id),"snapshot.json"));if(!s)recovery("Missing execution snapshot");
 try{const p=s.prepared;if(s.executionHash!==contentHash(p)||p.prompt.bundleHash!==createPromptSnapshot(p.prompt.bundle).bundleHash||p.transferHash!==contentHash(validateFlowTransferBundle(p.input.transferBundle)))recovery("Execution snapshot hash mismatch");}catch(e){if(e instanceof PromptWorkbenchError&&e.code==="RECOVERY_REQUIRED")throw e;recovery("Invalid execution snapshot");}return s;}
 async compact(id:string):Promise<{run:FlowRun;snapshot:FlowSnapshot}>{return withLedger(join(this.dir(id),"run.json"),async()=>{const stored=await optionalFlowJson<FlowRun & {ledgerHash:string}>(join(this.dir(id),"run.json"));if(!stored)throw new PromptWorkbenchError(404,"FLOW_NOT_FOUND");const {ledgerHash,...run}=stored;if(contentHash(run)!==ledgerHash)recovery("Flow ledger checksum mismatch");const s=await this.snapshot(id);if(run.flowId!==id||run.executionHash!==s.executionHash||run.promptHash!==s.prepared.prompt.bundleHash||run.transferHash!==s.prepared.transferHash||!Array.isArray(run.steps)||!Array.isArray(run.transitions)||!Number.isInteger(run.revision))recovery("Flow ledger identity/hash mismatch");
 if(!["queued","running","succeeded","failed","interrupted"].includes(run.status)||!["adaptive-activity","compat-version"].includes(run.flowKind)||run.startNodeId!==s.prepared.input.startNodeId||run.flowKind!==s.prepared.input.flowKind||!Number.isInteger(run.actualAICalls)||run.actualAICalls<0||(run.startedAt!==null&&(typeof run.startedAt!=="string"||!Number.isFinite(Date.parse(run.startedAt)))))recovery("Invalid compact ledger fields");
 const stepIds=new Set(run.steps.map(step=>step.stepId));
 if(stepIds.size!==run.steps.length||run.steps.some(step=>!new RegExp("^"+id+"-step-[0-9]{3}$").test(step.stepId))||run.steps.filter(step=>step.callStarted!==null).length!==run.actualAICalls)recovery("Invalid compact step identity/count");
 return {run,snapshot:s};});}
 async listIds():Promise<string[]>{try{return (await readdir(this.root,{withFileTypes:true})).filter(entry=>entry.isDirectory()&&flowPattern.test(entry.name)).map(entry=>entry.name).sort();}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return [];throw e;}}
 async read(id:string):Promise<FlowRun>{const {run}=await this.compact(id);
 const ids=new Set(run.steps.map(step=>step.stepId));if(ids.size!==run.steps.length||run.steps.some(step=>!new RegExp("^"+id+"-step-[0-9]{3}$").test(step.stepId)))recovery("Invalid flow step identity");
 let calls=0;await Promise.all(run.steps.filter(step=>step.requestHash!==null||step.artifactAvailable).map(async step=>{
 const detail=await this.readDetail(id,step.stepId);
 if(step.requestHash!==null){if(step.callStarted){calls++;if(!detail.callStarted)recovery("Missing committed callStarted");}if(detail.requestHash!==step.requestHash)recovery("Request hash mismatch");}
 if(step.artifactAvailable&&(detail.outputHash!==step.outputHash||detail.inputHash!==step.inputHash||detail.responseHash!==step.responseHash))recovery("Required artifact hash mismatch");
 }));
 if(calls!==run.actualAICalls)recovery("Durable callStarted count mismatch");return run;}
 async write(run:FlowRun):Promise<void>{const file=join(this.dir(run.flowId),"run.json");await withLedger(file,()=>atomicPromptWrite(file,{...run,ledgerHash:contentHash(run)}));}
 async detail(flowId: string, stepId: string): Promise<FlowStepDetail> {
  const run = await this.read(flowId);
  const record = run.steps.find(step => step.stepId === stepId);
  if (!record) throw new PromptWorkbenchError(404, "FLOW_STEP_NOT_FOUND");
  const intentionallyAbsent = record.status === "pending" || record.status === "seeded" ||
   (record.status === "skipped" && !record.artifactAvailable);
  if (intentionallyAbsent) {
   throw new PromptWorkbenchError(404, "FLOW_STEP_NOT_READY", record.reason ?? "Step has no executed artifact");
  }
  return this.readDetail(flowId, stepId);
 }
 async readDetail(flowId:string,stepId:string):Promise<FlowStepDetail>{const stored=await optionalFlowJson<FlowStepDetail & {artifactHash:string}>(this.stepFile(flowId,stepId));if(!stored)recovery("Missing required step artifact");const {artifactHash,...d}=stored;if(contentHash(d)!==artifactHash)recovery("Flow step metadata checksum mismatch");
 if(d.flowId!==flowId||d.stepId!==stepId||d.record.stepId!==stepId||contentHash(d.input)!==d.inputHash||(d.outputHash!==null&&contentHash(d.output)!==d.outputHash)||(d.requestHash!==null&&(!d.request||requestHash(d.request)!==d.requestHash)))recovery("Step artifact identity/hash mismatch");
 if(d.callStarted!==null){const call=await optionalFlowJson<{flowId:string;stepId:string;request:any;requestHash:string;at:string}>(join(this.dir(flowId),"steps",stepId+".call-started.json"));if(!call||call.flowId!==flowId||call.stepId!==stepId||call.at!==d.callStarted||call.requestHash!==d.requestHash||requestHash(call.request)!==call.requestHash)recovery("Durable callStarted identity/hash mismatch");}
 if(d.responseHash!==null){let raw:string;try{raw=await readFile(join(this.dir(flowId),"steps",stepId+".raw.txt"),"utf8");}catch{return recovery("Missing required provider raw");}if(rawHash(raw)!==d.responseHash||d.raw!==raw)recovery("Provider raw hash mismatch");}
 return d;}
 async writeDetail(detail:FlowStepDetail):Promise<void>{await atomicPromptWrite(this.stepFile(detail.flowId,detail.stepId),{...detail,artifactHash:contentHash(detail)});}
 async writeProgress(flowId:string,stepId:string,progress:AIStreamProgress):Promise<void>{await atomicPromptWrite(this.stepFile(flowId,stepId)+'.progress.json',aiStreamProgressSchema.parse(progress));}
 async readProgress(flowId:string,stepId:string):Promise<AIStreamProgress|null>{const raw=await optionalFlowJson<unknown>(this.stepFile(flowId,stepId)+'.progress.json');if(raw===null)return null;const parsed=aiStreamProgressSchema.safeParse(raw);if(!parsed.success)recovery('Invalid stream progress');return parsed.data;}
 async callStarted(flowId:string,stepId:string,request:unknown,hash:string,at:string):Promise<void>{await publishImmutableFlowJson(join(this.dir(flowId),"steps",stepId+".call-started.json"),{flowId,stepId,request,requestHash:hash,at});}
 async raw(flowId:string,stepId:string,raw:string):Promise<void>{const file=join(this.dir(flowId),"steps",stepId+".raw.txt"),temp=file+"."+randomUUID()+".tmp";await mkdir(join(file,".."),{recursive:true});try{await writeFile(temp,raw,{encoding:"utf8",flag:"wx"});try{await link(temp,file);}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;const existing=await readFile(file,"utf8");if(existing!==raw)recovery("Immutable raw collision");}}finally{await unlink(temp).catch(()=>{});}}
 async event(flowId:string,event:FlowTransition):Promise<void>{await publishImmutableFlowJson(join(this.dir(flowId),"events",String(event.seq).padStart(6,"0")+".json"),event);}
 async recover():Promise<void>{let entries:string[];try{entries=await readdir(join(this.root,"reservations"));}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return;throw e;}
 for(const name of entries.filter(n=>/^[a-f0-9]{64}\.json$/.test(n))){const reservation=await optionalFlowJson<{flowId:string;payloadHash:string}>(join(this.root,"reservations",name));if(!reservation)recovery("Missing reservation");const run=await this.read(reservation.flowId);if(run.status==="queued"||run.status==="running"){
 let calls=0;
 for(const step of run.steps){
 const call=await optionalFlowJson<{flowId:string;stepId:string;request:any;requestHash:string;at:string}>(join(this.dir(run.flowId),"steps",step.stepId+".call-started.json"));
 if(!call)continue;
 if(call.flowId!==run.flowId||call.stepId!==step.stepId||requestHash(call.request)!==call.requestHash)recovery("Interrupted callStarted hash mismatch");
 const detail=await this.readDetail(run.flowId,step.stepId);
 if(detail.requestHash!==null&&detail.requestHash!==call.requestHash)recovery("Interrupted request mismatch");
 detail.request=call.request;detail.requestHash=call.requestHash;detail.callStarted=call.at;step.requestHash=call.requestHash;step.callStarted=call.at;calls++;
 try{const raw=await readFile(join(this.dir(run.flowId),"steps",step.stepId+".raw.txt"),"utf8");detail.raw=raw;detail.responseHash=rawHash(raw);step.responseHash=detail.responseHash;}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
 detail.record=structuredClone(step);await this.writeDetail(detail);
 }
 run.actualAICalls=calls;
 run.status="interrupted";run.activeStepId=null;run.activeEdgeId=null;run.finishedAt=new Date().toISOString();run.durationMilliseconds=run.startedAt?Date.now()-Date.parse(run.startedAt):null;run.error={code:"FLOW_INTERRUPTED",stepId:null,message:"Execution interrupted; no automatic resume or provider retry"};run.revision++;await this.write(run);}}
 }
}
