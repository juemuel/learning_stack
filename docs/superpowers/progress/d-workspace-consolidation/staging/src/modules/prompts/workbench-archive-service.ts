import {join} from 'node:path';
import {z} from 'zod';
import type {WorkbenchArchiveResult} from '../../shared/workbench-library-contracts.js';
import {WorkbenchArchiveStore} from './workbench-archive-store.js';
import {PromptFlowStore} from './prompt-flow-store.js';
import {PromptWorkbenchError} from './prompt-store.js';
export const workbenchArchiveMutationSchema=z.object({archived:z.boolean()}).strict();
export class WorkbenchArchiveService {
 private readonly metadata:WorkbenchArchiveStore;
 constructor(runtimeRoot:string,private readonly flows:PromptFlowStore){this.metadata=new WorkbenchArchiveStore(join(runtimeRoot,'prompt-workbench','library-archive'));}
 read(flowId:string){return this.metadata.read(flowId);}
 async setArchived(flowId:string,input:unknown):Promise<WorkbenchArchiveResult>{
  const body=workbenchArchiveMutationSchema.safeParse(input);
  if(!body.success)throw new PromptWorkbenchError(400,'INVALID_ARCHIVE_REQUEST');
  return this.metadata.setArchived(flowId,body.data.archived,async()=>{
   const {run}=await this.flows.compact(flowId);
   if(run.status==='queued'||run.status==='running')throw new PromptWorkbenchError(409,'FLOW_NOT_TERMINAL','运行中的创作记录不能归档或恢复');
  });
 }
}
