import type {FastifyInstance} from 'fastify';
import {WorkbenchArchiveService} from './workbench-archive-service.js';
import {PromptWorkbenchError} from './prompt-store.js';
export async function registerWorkbenchArchiveRoutes(app:FastifyInstance,service:WorkbenchArchiveService):Promise<void>{
 app.put('/api/prompt-workbench/flows/:flowId/archive',async(request,reply)=>{
  try{return await service.setArchived((request.params as {flowId:string}).flowId,request.body);}
  catch(error){if(error instanceof PromptWorkbenchError)return reply.code(error.status).send({code:error.code,message:error.message});return reply.code(503).send({code:'ARCHIVE_WRITE_FAILED',message:'归档状态未确认，请确认同一操作结果'});}
 });
}
