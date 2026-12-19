import type {FastifyInstance,FastifyReply} from "fastify";
import {z} from "zod";
import {PromptWorkbenchError} from "./prompt-store.js";
import {courseIdSchema} from "../syllabus/syllabus-schema.js";
import type {WorkbenchCandidateService} from "./workbench-candidate-service.js";
const freeze=z.object({courseId:courseIdSchema,blueprintId:courseIdSchema,brief:z.string().max(4000).optional()}).strict(),publish=z.object({clientRequestId:z.string().trim().min(1).max(255),expectedOutputHash:z.string().regex(/^[a-f0-9]{64}$/),title:z.string().trim().min(1).max(200)}).strict();
function parse<T>(schema:z.ZodType<T>,value:unknown):T{const result=schema.safeParse(value);if(!result.success)throw new PromptWorkbenchError(400,"INVALID_CANDIDATE_REQUEST",result.error.issues.map(i=>i.path.join(".")+": "+i.message).join("；"));return result.data;}
export async function registerWorkbenchCandidateRoutes(app:FastifyInstance,service:WorkbenchCandidateService){const prefix="/api/prompt-workbench",guard=async(reply:FastifyReply,action:()=>Promise<unknown>)=>{try{return await action();}catch(e){return reply.code(e instanceof PromptWorkbenchError?e.status:500).send({code:e instanceof PromptWorkbenchError?e.code:"CANDIDATE_STATUS_UNKNOWN",message:(e as Error).message});}};
 app.get(prefix+"/course-sources",async(_r,reply)=>guard(reply,async()=>({courses:await service.sources()})));
 app.post(prefix+"/course-sources/freeze",async(r,reply)=>guard(reply,()=>service.freeze(parse(freeze,r.body))));
 app.get(prefix+"/flows/:flowId/candidate",async(r,reply)=>guard(reply,()=>service.candidate((r.params as {flowId:string}).flowId)));
 app.post(prefix+"/flows/:flowId/candidate/publish",async(r,reply)=>guard(reply,()=>service.publish((r.params as {flowId:string}).flowId,parse(publish,r.body))));
}
