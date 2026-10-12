import { mkdir, readFile, writeFile, readdir, unlink, link } from "node:fs/promises";
import { join, dirname } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { renameWithRetry } from "../authoring/fs-utils.js";
import type { AIGatewayRequest } from "../ai/ai-gateway.js";
import type { PromptNodeId, PromptRevisionSummary, PromptTrial } from "../../shared/prompt-contracts.js";
import { createPromptSnapshot, ACCEPTED_PROMPTS, DEVELOPMENT_PROMPTS, type PromptSnapshot } from "./prompt-bundle.js";
export class PromptWorkbenchError extends Error { constructor(readonly status:number,readonly code:string,message=code){super(message);} }
export interface PromptPointer { schemaVersion:1; activeRevisionId:string|null; draftRevisionId:string|null; }
interface StoredRevision extends PromptSnapshot { createdAt:string; }
export interface StoredTrial { trial:PromptTrial; bundle:PromptSnapshot; request:AIGatewayRequest; clientRequestId:string; payloadHash:string; }
export interface TrialReservation { trialId:string; payloadHash:string; }
export const requestHash=(request:AIGatewayRequest)=>createHash("sha256").update(JSON.stringify(request)).digest("hex");
export const rawHash=(raw:string)=>createHash("sha256").update(raw).digest("hex");
const revisionIdPattern=/^[a-f0-9]{64}$/;
const trialIdPattern=/^trial-[a-f0-9-]{36}$/;
async function optionalJson<T>(file:string):Promise<T|null>{try{return JSON.parse(await readFile(file,"utf8")) as T;}catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return null;throw new PromptWorkbenchError(409,"PROMPT_RECOVERY_REQUIRED","Unreadable prompt state");}}
export async function atomicPromptWrite(file:string,value:unknown):Promise<void>{await mkdir(dirname(file),{recursive:true});const temp=file+"."+randomUUID()+".tmp";try{await writeFile(temp,JSON.stringify(value,null,2)+"\n","utf8");await renameWithRetry(temp,file);}catch(error){await unlink(temp).catch(()=>{});throw error;}}
/** Fixed server-owned paths; API inputs never supply filenames. */
export class PromptStore {
 private tail:Promise<unknown>=Promise.resolve();
 constructor(readonly root:string,readonly trialsRoot:string){}
 async locked<T>(action:()=>Promise<T>):Promise<T>{const next=this.tail.then(action,action);this.tail=next.then(()=>{},()=>{});return next;}
 async readPointer():Promise<PromptPointer>{const raw=await optionalJson<PromptPointer>(join(this.root,"pointer.json"));if(raw===null)return {schemaVersion:1,activeRevisionId:null,draftRevisionId:null};if(raw.schemaVersion!==1 || Object.keys(raw).sort().join(",")!=="activeRevisionId,draftRevisionId,schemaVersion" || [raw.activeRevisionId,raw.draftRevisionId].some(id=>id!==null&&(typeof id!=="string"||!revisionIdPattern.test(id))))throw new PromptWorkbenchError(409,"PROMPT_RECOVERY_REQUIRED");return raw;}
 async writePointer(pointer:PromptPointer):Promise<void>{await atomicPromptWrite(join(this.root,"pointer.json"),pointer);}
 async readRevision(id:string):Promise<PromptSnapshot>{
  if(id==="builtin-default")return createPromptSnapshot(ACCEPTED_PROMPTS);
  if(id==="builtin-development")return createPromptSnapshot(DEVELOPMENT_PROMPTS);
  if(!revisionIdPattern.test(id))throw new PromptWorkbenchError(404,"PROMPT_REVISION_NOT_FOUND");
  const raw=await optionalJson<StoredRevision>(join(this.root,"revisions",id+".json"));
  if(raw===null){for(const bundle of [ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS]){const builtin=createPromptSnapshot(bundle);if(builtin.revisionId===id)return builtin;}throw new PromptWorkbenchError(404,"PROMPT_REVISION_NOT_FOUND");}
  const snapshot=createPromptSnapshot(raw.bundle);if(raw.revisionId!==id||raw.bundleHash!==snapshot.bundleHash||id!==snapshot.revisionId||typeof raw.createdAt!=="string")throw new PromptWorkbenchError(409,"PROMPT_RECOVERY_REQUIRED","Prompt revision hash mismatch");return snapshot;
 }
 async writeRevision(snapshot:PromptSnapshot):Promise<void>{
  await mkdir(join(this.root,"revisions"),{recursive:true});
  const file=join(this.root,"revisions",snapshot.revisionId+".json");
  const temp=file+"."+randomUUID()+".tmp";
  try {
   await writeFile(temp,JSON.stringify({...snapshot,createdAt:new Date().toISOString()},null,2)+"\n",{encoding:"utf8",flag:"wx"});
   // Same-directory hard link atomically publishes complete bytes exclusively;
   // unlike rename-overwrite it preserves an existing immutable revision's timestamp.
   try { await link(temp,file); }
   catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;await this.readRevision(snapshot.revisionId);}
  } finally { await unlink(temp).catch(()=>{}); }
 }
 async history():Promise<PromptRevisionSummary[]>{const builtin:PromptRevisionSummary[]=[{...createPromptSnapshot(ACCEPTED_PROMPTS),revisionId:"builtin-default",title:"正式默认（已接受基线）",sourceCommit:"3653eb9b",createdAt:null,baseProfile:"accepted" as const,builtin:true},{...createPromptSnapshot(DEVELOPMENT_PROMPTS),revisionId:"builtin-development",title:"开发实验基线（未作教学验收）",sourceCommit:"0f432042",createdAt:null,baseProfile:"development" as const,builtin:true}].map(({revisionId,bundleHash,title,sourceCommit,createdAt,baseProfile,builtin})=>({revisionId,bundleHash,title,sourceCommit,createdAt,baseProfile,builtin}));
  let files:string[];try{files=await readdir(join(this.root,"revisions"));}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return builtin;throw e;}
  for(const file of files.filter(f=>/^[a-f0-9]{64}\.json$/.test(f))){const id=file.slice(0,-5);const revision=await this.readRevision(id);const stored=await optionalJson<StoredRevision>(join(this.root,"revisions",file));builtin.push({revisionId:id,bundleHash:revision.bundleHash,title:"配置版本 "+id.slice(0,10),sourceCommit:null,createdAt:stored!.createdAt,baseProfile:revision.bundle.baseProfile,builtin:false});}
  return builtin;
 }
 async recordUse(snapshot:PromptSnapshot,nodeId:PromptNodeId,request:AIGatewayRequest,operationId?:string):Promise<void>{await this.writeRevision(snapshot);await atomicPromptWrite(join(this.root,"uses",randomUUID()+".json"),{schemaVersion:1,bundleHash:snapshot.bundleHash,revisionId:snapshot.revisionId,nodeId,requestHash:requestHash(request),operationId:operationId??null,recordedAt:new Date().toISOString()});}
 private trialDir(id:string):string{if(!trialIdPattern.test(id))throw new PromptWorkbenchError(404,"PROMPT_TRIAL_NOT_FOUND");return join(this.trialsRoot,id);}
 async readTrial(id:string):Promise<StoredTrial>{const dir=this.trialDir(id);const record=await optionalJson<StoredTrial>(join(dir,"record.json"));if(record===null)throw new PromptWorkbenchError(404,"PROMPT_TRIAL_NOT_FOUND");if(record.trial.trialId!==id||!record.request||!record.bundle||typeof record.payloadHash!=="string")throw new PromptWorkbenchError(409,"PROMPT_RECOVERY_REQUIRED");return record;}
 async writeTrial(record:StoredTrial):Promise<void>{await atomicPromptWrite(join(this.trialDir(record.trial.trialId),"record.json"),record);}
 private reservationFile(key:string):string{return join(this.trialsRoot,"reservations",rawHash(key)+".json");}
 async reserveAvailable(record:StoredTrial,providerAvailable:boolean):Promise<{record:StoredTrial;created:boolean}>{return this.locked(async()=>{const found=await optionalJson<TrialReservation>(this.reservationFile(record.clientRequestId));if(found){if(found.payloadHash!==record.payloadHash)throw new PromptWorkbenchError(409,"PROMPT_TRIAL_KEY_REUSED");return {record:await this.readTrial(found.trialId),created:false};}
  if(!providerAvailable)throw new PromptWorkbenchError(503,"AI_UNAVAILABLE","No AI provider configured");
  const dir=this.trialDir(record.trial.trialId);await mkdir(dir,{recursive:true});await atomicPromptWrite(join(dir,"bundle.json"),record.bundle);await atomicPromptWrite(join(dir,"request.json"),record.request);await this.writeTrial(record);await atomicPromptWrite(this.reservationFile(record.clientRequestId),{trialId:record.trial.trialId,payloadHash:record.payloadHash});return {record,created:true};});}
 async saveRaw(id:string,raw:string):Promise<void>{await writeFile(join(this.trialDir(id),"raw-response.txt"),raw,{encoding:"utf8",flag:"wx"});}
 async recoverInterruptedTrials():Promise<void>{let entries:string[];try{entries=await readdir(this.trialsRoot);}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return;throw e;}for(const id of entries.filter(id=>trialIdPattern.test(id))){const record=await this.readTrial(id);if(record.trial.status==="queued"||record.trial.status==="running"){let raw:string|null=null;try{raw=await readFile(join(this.trialDir(id),"raw-response.txt"),"utf8");}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}record.trial={...record.trial,status:"failed",finishedAt:new Date().toISOString(),rawResponse:raw,responseHash:raw===null?null:rawHash(raw),error:"Trial interrupted; no automatic retry",validation:{status:"not-run",issues:["Process ended before trial completed"]}};await this.writeTrial(record);}}}
}
