import type { FastifyInstance,FastifyReply } from "fastify";
import { z } from "zod";
import type { PromptFlowService } from "./prompt-flow-service.js";
import type { FlowPreviewInput,FlowStartInput,FlowSaveDraftInput,FlowProcessingPreviewInput } from "../../shared/prompt-flow-contracts.js";
import { PromptWorkbenchError } from "./prompt-store.js";
import { flowPreviewInputSchema } from "./prompt-flow-input.js";
const revision=z.string().min(1).max(128),draft=z.object({expectedDraftRevisionId:revision.nullable(),bundle:z.unknown()}).strict(),activate=z.object({expectedDraftRevisionId:revision,expectedActiveRevisionId:revision}).strict(),restore=z.object({expectedDraftRevisionId:revision.nullable(),revisionId:revision}).strict();
const start=flowPreviewInputSchema.extend({clientRequestId:z.string().trim().min(1).max(255)}).strict();
const processing=z.object({transferBundle:z.unknown(),templateStepId:z.enum(["outline-input-transfer","version-select","plan-context-transfer","slot-select","activity-context-transfer"]),inputSource:z.enum(["example","custom"]),input:z.unknown().optional()}).strict();
function parse<T>(schema:z.ZodType<T>,value:unknown):T{const r=schema.safeParse(value);if(!r.success)throw new PromptWorkbenchError(400,"INVALID_FLOW_REQUEST",r.error.issues.map(i=>i.path.join(".")+": "+i.message).join("; "));return r.data;}
export async function registerPromptFlowRoutes(app:FastifyInstance,service:PromptFlowService):Promise<void>{
 const guard=async(reply:FastifyReply,fn:()=>Promise<unknown>)=>{try{return await fn();}catch(e){if(e instanceof PromptWorkbenchError)return reply.code(e.status).send({code:e.code,message:e.message});return reply.code(409).send({code:"RECOVERY_REQUIRED",message:(e as Error).message});}};
 const prefix="/api/prompt-workbench";
 app.get(prefix+"/flow-workspace",async(_r,reply)=>guard(reply,()=>service.workspace()));
 app.put(prefix+"/flow-config/draft",async(r,reply)=>guard(reply,()=>service.saveDraft(parse(draft,r.body) as FlowSaveDraftInput)));
 app.post(prefix+"/flow-config/activate",async(r,reply)=>guard(reply,()=>service.activate(parse(activate,r.body))));
 app.post(prefix+"/flow-config/restore",async(r,reply)=>guard(reply,()=>service.restore(parse(restore,r.body))));
 app.post(prefix+"/flow-preview",async(r,reply)=>guard(reply,()=>service.preview(parse(flowPreviewInputSchema,r.body) as FlowPreviewInput)));
 app.post(prefix+"/flow-processing-preview",async(r,reply)=>guard(reply,()=>service.processingPreview(parse(processing,r.body) as FlowProcessingPreviewInput)));
 app.post(prefix+"/flows",async(r,reply)=>guard(reply,async()=>reply.code(202).send(await service.start(parse(start,r.body) as FlowStartInput))));
 app.post(prefix+'/flows/:flowId/cancel',async(r,reply)=>guard(reply,()=>{parse(z.object({}).strict(),r.body??{});return service.cancel((r.params as {flowId:string}).flowId);}));
 app.get(prefix+"/flows/:flowId",async(r,reply)=>guard(reply,()=>service.get((r.params as {flowId:string}).flowId)));
 app.get(prefix+"/flows/:flowId/steps/:stepId",async(r,reply)=>guard(reply,()=>{const {flowId,stepId}=r.params as {flowId:string;stepId:string};return service.step(flowId,stepId);}));
}
