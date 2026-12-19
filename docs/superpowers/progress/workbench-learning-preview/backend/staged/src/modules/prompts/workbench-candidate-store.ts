import {join} from "node:path";
import {readdir} from "node:fs/promises";
import {contentHash} from "./prompt-bundle.js";
import {atomicPromptWrite,PromptWorkbenchError} from "./prompt-store.js";
import {optionalFlowJson,publishImmutableFlowJson} from "./prompt-flow-transfer-config.js";
import type {FrozenWorkbenchSource,WorkbenchCandidate,WorkbenchPublishResult} from "../../shared/workbench-candidate-contracts.js";
export interface PublishReservation {keyHash:string;requestHash:string;candidate:WorkbenchCandidate;title:string;courseId:string;contractRevisionId:string;syllabusRevisionId:string;planJobId:string;activityJobId:string;planId:string;activitySnapshotId:string;createdAt:string;state:"pending"|"completed";result:WorkbenchPublishResult|null;}
export class WorkbenchCandidateStore {
 private tail:Promise<unknown>=Promise.resolve();constructor(readonly root:string){}
 locked<T>(action:()=>Promise<T>):Promise<T>{const next=this.tail.then(action,action);this.tail=next.then(()=>{},()=>{});return next;}
 private path(kind:string,id:string){if(!/^[0-9a-f]{64}$/.test(id))throw new PromptWorkbenchError(400,"INVALID_CANDIDATE_ID");return join(this.root,kind,id+".json");}
 async source(ref:string):Promise<FrozenWorkbenchSource>{if(!/^source-[0-9a-f]{64}$/.test(ref))throw new PromptWorkbenchError(400,"INVALID_SOURCE_REF");const data=await optionalFlowJson<FrozenWorkbenchSource>(this.path("sources",ref.slice(7)));if(!data)throw new PromptWorkbenchError(404,"SOURCE_NOT_FOUND");const {sourceRef,...payload}=data;if(sourceRef!==ref||"source-"+contentHash(payload)!==ref)throw new PromptWorkbenchError(409,"RECOVERY_REQUIRED","来源冻结校验失败");return data;}
 async saveSource(payload:Omit<FrozenWorkbenchSource,"sourceRef">):Promise<FrozenWorkbenchSource>{const sourceRef="source-"+contentHash(payload),data={...payload,sourceRef};await publishImmutableFlowJson(this.path("sources",sourceRef.slice(7)),data);return data;}
 async reservation(keyHash:string):Promise<PublishReservation|null>{const stored=await optionalFlowJson<{hash:string;data:PublishReservation}>(this.path("reservations",keyHash));if(!stored)return null;if(stored.hash!==contentHash(stored.data)||stored.data.keyHash!==keyHash)throw new PromptWorkbenchError(409,"RECOVERY_REQUIRED","发布凭据校验失败");return stored.data;}
 async saveReservation(data:PublishReservation):Promise<void>{await atomicPromptWrite(this.path("reservations",data.keyHash),{hash:contentHash(data),data});}
 async pending():Promise<PublishReservation[]>{let files:string[]=[];try{files=await readdir(join(this.root,"reservations"));}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}const records=await Promise.all(files.filter(f=>/^[0-9a-f]{64}\.json$/.test(f)).map(f=>this.reservation(f.slice(0,-5))));return records.filter((r):r is PublishReservation=>r!==null&&r.state==="pending");}
}
