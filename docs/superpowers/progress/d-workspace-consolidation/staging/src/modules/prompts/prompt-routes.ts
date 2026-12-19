import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PROMPT_NODE_IDS } from "../../shared/prompt-contracts.js";
import type { PromptWorkbenchService } from "./prompt-workbench-service.js";
import { PromptWorkbenchError } from "./prompt-store.js";
const revision=z.string().min(1).max(128);
const bundle=z.unknown();
const preview=z.object({nodeId:z.enum(PROMPT_NODE_IDS),bundle,context:z.unknown().optional()}).strict();
const draft=z.object({expectedDraftRevisionId:revision.nullable(),bundle}).strict();
const activate=z.object({expectedDraftRevisionId:revision,expectedActiveRevisionId:revision}).strict();
const restore=z.object({expectedDraftRevisionId:revision.nullable(),revisionId:revision}).strict();
const trial=preview.extend({clientRequestId:z.string().min(1).max(255)}).strict();
function parse<T>(schema:z.ZodType<T>,input:unknown):T{const result=schema.safeParse(input);if(!result.success)throw new PromptWorkbenchError(400,"INVALID_PROMPT_REQUEST",result.error.issues.map(i=>i.path.join(".")+": "+i.message).join("; "));return result.data;}
export async function registerPromptRoutes(app:FastifyInstance,service:PromptWorkbenchService):Promise<void>{
 const guard=async(reply:any,fn:()=>Promise<unknown>)=>{try{return await fn();}catch(error){if(error instanceof PromptWorkbenchError)return reply.code(error.status).send({code:error.code,message:error.message});throw error;}};
 app.get("/api/prompt-workbench",async(_r,reply)=>guard(reply,()=>service.workspace()));
 app.put("/api/prompt-workbench/draft",async(r,reply)=>guard(reply,()=>service.saveDraft(parse(draft,r.body) as Parameters<typeof service.saveDraft>[0])));
 app.post("/api/prompt-workbench/activate",async(r,reply)=>guard(reply,()=>service.activate(parse(activate,r.body))));
 app.post("/api/prompt-workbench/restore",async(r,reply)=>guard(reply,()=>service.restore(parse(restore,r.body))));
 app.post("/api/prompt-workbench/preview",async(r,reply)=>guard(reply,()=>service.preview(parse(preview,r.body) as Parameters<typeof service.preview>[0])));
 app.post("/api/prompt-workbench/trials",async(r,reply)=>guard(reply,async()=>{const result=await service.startTrial(parse(trial,r.body) as Parameters<typeof service.startTrial>[0]);return reply.code(202).send(result);}));
 app.get("/api/prompt-workbench/trials/:trialId",async(r,reply)=>guard(reply,()=>service.getTrial((r.params as {trialId:string}).trialId)));
}
