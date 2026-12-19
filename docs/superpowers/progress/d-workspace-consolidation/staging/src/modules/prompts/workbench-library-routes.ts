import {registerWorkbenchArchiveRoutes} from './workbench-archive-routes.js';
import type {FastifyInstance,FastifyReply} from 'fastify';
import {z} from 'zod';
import {WorkbenchLibraryService} from './workbench-library-service.js';
import {PromptWorkbenchError} from './prompt-store.js';
const querySchema=z.object({limit:z.string().regex(/^[1-9][0-9]*$/).transform(Number).optional(),cursor:z.string().optional(),query:z.string().optional(),status:z.enum(['queued','running','succeeded','failed','interrupted']).optional(),archive:z.enum(['active','archived','all']).optional()}).strict();
export async function registerWorkbenchLibraryRoutes(app:FastifyInstance,service:WorkbenchLibraryService):Promise<void>{
 const guard=async(reply:FastifyReply,action:()=>Promise<unknown>)=>{try{return await action();}catch(e){if(e instanceof PromptWorkbenchError)return reply.code(e.status).send({code:e.code,message:e.message});return reply.code(409).send({code:'RECOVERY_REQUIRED',message:'记录库不可读取'});}};
 await registerWorkbenchArchiveRoutes(app,service.archiveService);
 const prefix='/api/prompt-workbench';
 app.get(prefix+'/flows',async(request,reply)=>guard(reply,()=>{const parsed=querySchema.safeParse(request.query);if(!parsed.success)throw new PromptWorkbenchError(400,'INVALID_LIBRARY_REQUEST');return service.list(parsed.data);}));
 app.get(prefix+'/flows/:flowId/publications',async(request,reply)=>guard(reply,()=>service.publications((request.params as {flowId:string}).flowId)));
 app.get(prefix+'/courses/:courseId/origin',async(request,reply)=>guard(reply,async()=>({origin:await service.origin((request.params as {courseId:string}).courseId)})));
}
