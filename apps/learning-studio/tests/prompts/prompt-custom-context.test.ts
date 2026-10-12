import { afterEach, expect, it } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { PromptWorkbenchService } from "../../src/modules/prompts/prompt-workbench-service.js";
import { registerPromptRoutes } from "../../src/modules/prompts/prompt-routes.js";
import { examplePromptContext } from "../../src/modules/prompts/prompt-examples.js";
import { ACCEPTED_PROMPTS, DEVELOPMENT_PROMPTS, createPromptSnapshot } from "../../src/modules/prompts/prompt-bundle.js";
import { PROMPT_NODE_IDS, type PromptNodeId } from "../../src/shared/prompt-contracts.js";
const cleanup:Array<()=>Promise<void>>=[];
afterEach(async()=>{for(const fn of cleanup.splice(0).reverse())await fn();});
async function fixture(){const root=await mkdtemp(join(tmpdir(),"prompt-context-tests-"));cleanup.push(()=>rm(root,{recursive:true,force:true,maxRetries:10}));let calls=0;const service=await PromptWorkbenchService.open({root:join(root,"config"),trialsRoot:join(root,"trials"),gateway:{complete:async()=>{calls++;return "{}";}},model:"recording"});const app=Fastify();await registerPromptRoutes(app,service);cleanup.push(()=>app.close());return {root,app,calls:()=>calls};}
const invalid:Array<{node:PromptNodeId;path:string;mutate:(o:any)=>void}>=[
 {node:"version-content",path:"blueprint",mutate:o=>{o.blueprint={};o.learningDesign={};o.teachingNorms={};}},
 {node:"course-outline",path:"approvedContract",mutate:o=>o.approvedContract={}},
 {node:"activity-editor",path:"draft",mutate:o=>o.draft=null},
 {node:"activity-assessment",path:"edited",mutate:o=>o.edited=null},
 {node:"course-contract",path:"seed.references",mutate:o=>o.seed.references=[{label:"demo",content:42}]},
 {node:"learning-design",path:"current",mutate:o=>o.current={}},
 {node:"course-outline",path:"base",mutate:o=>o.base={}},
 {node:"version-content",path:"learningDesign.assessment.formats",mutate:o=>o.learningDesign.assessment.formats=[42]},
 {node:"version-content",path:"teachingNorms.interactionRules",mutate:o=>o.teachingNorms.interactionRules=[false]},
 {node:"activity-plan",path:"blueprint.boundaries.safety",mutate:o=>o.blueprint.boundaries.safety="bad"},
 {node:"activity-draft",path:"slot.order",mutate:o=>o.slot.order="zero"},
 {node:"activity-draft",path:"plan.slots",mutate:o=>o.plan.slots=[{}]},
 {node:"activity-draft",path:"remainingLoadBudget.max",mutate:o=>o.remainingLoadBudget.max="many"},
 {node:"answer-judge",path:"acceptedValues",mutate:o=>o.acceptedValues=[{}]},
 {node:"activity-editor",path:"draft",mutate:o=>delete o.draft},
 {node:"activity-editor",path:"draft",mutate:o=>o.draft=[]},
 {node:"activity-assessment",path:"edited",mutate:o=>delete o.edited},
 {node:"activity-assessment",path:"edited.activity",mutate:o=>o.edited.activity={}},
 {node:"activity-editor",path:"originalRequest.user.learningDesign",mutate:o=>{const frozen=JSON.parse(o.originalRequest.user);frozen.learningDesign={};o.originalRequest.user=JSON.stringify(frozen);}},
 {node:"activity-assessment",path:"originalRequest.user.blueprint",mutate:o=>{const frozen=JSON.parse(o.originalRequest.user);frozen.blueprint={};o.originalRequest.user=JSON.stringify(frozen);}}
];
it.each(invalid)("$node rejects malformed $path before preview/reservation/gateway",async ({node,path,mutate})=>{const f=await fixture();const context=examplePromptContext(node) as any;mutate(context);for(const endpoint of ["preview","trials"]){const payload={nodeId:node,bundle:ACCEPTED_PROMPTS,context,...(endpoint==="trials"?{clientRequestId:"must-not-reserve"}:{})};const response=await f.app.inject({method:"POST",url:"/api/prompt-workbench/"+endpoint,payload});expect(response.statusCode).toBe(400);expect(response.json().code).toBe("INVALID_PROMPT_CONTEXT");expect(response.json().message).toContain(path);}expect(f.calls()).toBe(0);expect(await readdir(f.root)).toEqual([]);});
it.each([ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS])("all nine legal custom contexts equal the selected profile default",async bundle=>{const f=await fixture();const snapshot=createPromptSnapshot(bundle);for(const nodeId of PROMPT_NODE_IDS){const defaults=await f.app.inject({method:"POST",url:"/api/prompt-workbench/preview",payload:{nodeId,bundle}});const custom=await f.app.inject({method:"POST",url:"/api/prompt-workbench/preview",payload:{nodeId,bundle,context:examplePromptContext(nodeId,snapshot)}});expect(defaults.statusCode).toBe(200);expect(custom.statusCode,custom.body).toBe(200);expect(custom.json().request).toEqual(defaults.json().request);}expect(f.calls()).toBe(0);expect(await readdir(f.root)).toEqual([]);});
it("custom editor can repair a nonempty malformed draft rather than requiring final activity schema",async()=>{const f=await fixture();const context:any=examplePromptContext("activity-editor");delete context.draft.activity.completionRule;const response=await f.app.inject({method:"POST",url:"/api/prompt-workbench/preview",payload:{nodeId:"activity-editor",bundle:ACCEPTED_PROMPTS,context}});expect(response.statusCode,response.body).toBe(200);expect(JSON.parse(response.json().request.user).draft.activity.completionRule).toBeUndefined();expect(f.calls()).toBe(0);expect(await readdir(f.root)).toEqual([]);});
