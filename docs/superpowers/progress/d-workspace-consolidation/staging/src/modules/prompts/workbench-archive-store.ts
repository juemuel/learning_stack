import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {z} from 'zod';
import {atomicPromptWrite,PromptWorkbenchError} from './prompt-store.js';
import type {WorkbenchArchiveResult} from '../../shared/workbench-library-contracts.js';

const flowIdPattern=/^flow-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const common={schemaVersion:z.literal(1),flowId:z.string().regex(flowIdPattern)};
const metadataSchema=z.discriminatedUnion('archived',[
 z.object({...common,archived:z.literal(true),archivedAt:z.string().datetime()}).strict(),
 z.object({...common,archived:z.literal(false),archivedAt:z.null()}).strict()
]);
export interface WorkbenchArchiveState {flowId:string;archived:boolean|null;archivedAt:string|null;issue:string|null;}
// Metadata readers and writers share one queue per normalized absolute path across instances.
const operations=new Map<string,Promise<void>>();
async function coordinated<T>(file:string,action:()=>Promise<T>):Promise<T>{
 const absolute=resolve(file),key=process.platform==='win32'?absolute.toLowerCase():absolute;
 const previous=operations.get(key)??Promise.resolve(),operation=previous.then(action,action),tail=operation.then(()=>{},()=>{});
 operations.set(key,tail);
 try{return await operation;}finally{if(operations.get(key)===tail)operations.delete(key);}
}
export class WorkbenchArchiveStore {
 constructor(readonly root:string){}
 private file(flowId:string):string{if(!flowIdPattern.test(flowId))throw new PromptWorkbenchError(404,'FLOW_NOT_FOUND');return join(this.root,flowId+'.json');}
 private async readState(file:string,flowId:string):Promise<WorkbenchArchiveState>{
  try{
   const state=metadataSchema.parse(JSON.parse(await readFile(file,'utf8')));
   if(state.flowId!==flowId)throw new Error('Archive identity mismatch');
   return {flowId,archived:state.archived,archivedAt:state.archivedAt,issue:null};
  }catch(error){
   if((error as NodeJS.ErrnoException).code==='ENOENT')return {flowId,archived:false,archivedAt:null,issue:null};
   return {flowId,archived:null,archivedAt:null,issue:'归档状态不可读取或校验失败；请检查归档元数据'};
  }
 }
 read(flowId:string):Promise<WorkbenchArchiveState>{const file=this.file(flowId);return coordinated(file,()=>this.readState(file,flowId));}
 setArchived(flowId:string,archived:boolean,beforeWrite:()=>Promise<void>):Promise<WorkbenchArchiveResult>{
  const file=this.file(flowId);
  return coordinated(file,async()=>{
   const previous=await this.readState(file,flowId);
   if(previous.archived===null)throw new PromptWorkbenchError(409,'ARCHIVE_RECOVERY_REQUIRED',previous.issue!);
   // Even a no-op must verify the actual flow identity and terminal state.
   await beforeWrite();
   if(previous.archived===archived)return {flowId,archived,archivedAt:previous.archivedAt};
   const result={flowId,archived,archivedAt:archived?new Date().toISOString():null};
   await atomicPromptWrite(file,{schemaVersion:1,...result});return result;
  });
 }
}
