import { expect, it } from "vitest";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, ACCEPTED_PROMPTS, validatePromptBundle } from "../../src/modules/prompts/prompt-bundle.js";
import { compilePromptRequest } from "../../src/modules/prompts/prompt-compiler.js";
import { examplePromptContext } from "../../src/modules/prompts/prompt-examples.js";
import { PROMPT_NODE_IDS } from "../../src/shared/prompt-contracts.js";
it("nine node compiler produces complete requests with immutable captured configuration", () => {
 const snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS);
 for(const id of PROMPT_NODE_IDS){ const request=compilePromptRequest(id,examplePromptContext(id),snapshot);expect(request.system.length).toBeGreaterThan(100);expect(request.user.length).toBeGreaterThan(10); }
 expect(Object.isFrozen(snapshot.bundle.texts)).toBe(true);
 expect(createPromptSnapshot(ACCEPTED_PROMPTS).bundleHash).not.toBe(snapshot.bundleHash);
});
it("rejects undeclared keys, variables and protected changes",()=>{
 expect(()=>validatePromptBundle({...DEVELOPMENT_PROMPTS,texts:{...DEVELOPMENT_PROMPTS.texts,unknown:"x"}})).toThrow();
 const key=Object.keys(DEVELOPMENT_PROMPTS.texts).find(k=>k.endsWith(".guidance"))!;
 expect(()=>validatePromptBundle({...DEVELOPMENT_PROMPTS,texts:{...DEVELOPMENT_PROMPTS.texts,[key]:"{{env.API_KEY}}"}})).toThrow();
});
import { AiAnswerJudge } from "../../src/modules/learning/answer-judge.js";
import { AIAdaptiveGenerator } from "../../src/modules/adaptive/ai-adaptive-generator.js";
import type { PromptSource } from "../../src/modules/prompts/prompt-bundle.js";
it("failed provenance persistence prevents any real gateway call",async()=>{
 let calls=0;const source:PromptSource={capture:()=>createPromptSnapshot(DEVELOPMENT_PROMPTS),recordUse:async()=>{throw new Error("storage fault");}};
 const judge=new AiAnswerJudge({complete:async()=>{calls++;return '{"verdict":"correct","feedback":"ok"}';}},source);
 await expect(judge.judge(examplePromptContext("answer-judge") as any)).rejects.toThrow("storage fault");expect(calls).toBe(0);
});
it("activity uses original immutable configuration and input across await-time changes",async()=>{
 let snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS);const original=snapshot;const uses:string[]=[];const requests:any[]=[];
 const source:PromptSource={capture:()=>snapshot,recordUse:async(s)=>{uses.push(s.bundleHash);}};
 const ctx:any=examplePromptContext("activity-draft");
 const output={activity:{id:ctx.slot.slotId,title:"demo",kind:"reading",purpose:"demo",contentBlocks:[{type:"prose",blockId:ctx.slot.slotId+"-body",paragraphs:["demo"]}],questionBindings:[],completionRule:{type:"content-read"}},questions:[],coveredGoals:ctx.slot.requiredCoverage,teachingSummary:"demo"};
 const generator=new AIAdaptiveGenerator({complete:async(r)=>{requests.push(r);if(requests.length===1){snapshot=createPromptSnapshot(ACCEPTED_PROMPTS);ctx.slot.goal="await changed";}return JSON.stringify(output);}},async()=>{},async()=>{},source);
 await generator.generateActivity(ctx);
 expect(requests).toHaveLength(2);expect(uses).toEqual([original.bundleHash,original.bundleHash]);expect(JSON.parse(requests[1].user).context.slot.goal).not.toBe("await changed");
});
import committedRequests from "./fixtures/committed-requests.json";
import committedOriginalBundles from "./fixtures/committed-original-bundles.json";
it.each(["accepted","development"] as const)("all nine requests exactly preserve real committed %s baseline",profile=>{
 // These requests are independently captured original-commit oracles, not current editable defaults.
 expect(committedOriginalBundles.sources[profile]).toBe(committedRequests.sources[profile]);
 const snapshots=createPromptSnapshot(validatePromptBundle(committedOriginalBundles.profiles[profile]));
 for(const node of PROMPT_NODE_IDS){const entry=committedRequests.profiles[profile][node];expect(compilePromptRequest(node,entry.context,snapshots),node).toEqual(entry.request);}
});
it.each(["accepted","development"] as const)("current %s requests preserve all original fields outside exactly three versioned checkpoint blocks",profile=>{
 const snapshot=createPromptSnapshot(profile==="accepted"?ACCEPTED_PROMPTS:DEVELOPMENT_PROMPTS);
 const guided=new Set(["activity-draft","activity-editor","activity-assessment"]);
 for(const node of PROMPT_NODE_IDS){
  const entry=committedRequests.profiles[profile][node],request=compilePromptRequest(node,entry.context,snapshot);
  const expectedBlocks=guided.has(node)?1:0;
  expect(request.system.match(/\[progressive-checkpoints-v1\]/g)?.length??0,node).toBe(expectedBlocks);
  expect(request.system.match(/\[\/progressive-checkpoints-v1\]/g)?.length??0,node).toBe(expectedBlocks);
  const blocks=request.system.match(/\n\[progressive-checkpoints-v1\][\s\S]*?\[\/progressive-checkpoints-v1\]/g)??[];
  expect(blocks.length,node).toBe(expectedBlocks);
  const baseline={...request,system:request.system.replace(/\n\[progressive-checkpoints-v1\][\s\S]*?\[\/progressive-checkpoints-v1\]/g,"")};
  expect(baseline,node).toEqual(entry.request);
 }
});
import { AiOutlineGenerator } from "../../src/modules/syllabus/ai-outline-generator.js";
import { AiContractGenerator } from "../../src/modules/syllabus/ai-contract-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
it("outer contract correction freezes config and caller input before first await",async()=>{
 let snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS);const requests:any[]=[];const hashes:string[]=[];
 const source:PromptSource={capture:()=>snapshot,recordUse:async(s)=>{hashes.push(s.bundleHash);}};
 const input:any=examplePromptContext("course-contract");input.seed.source="user";
 const record=await new FakeContractGenerator().generate(input);
 const envelope={intent:{subject:"compound interest",inferredGoals:["learn"],inferredLearnerBoundary:[],inferredDomainMode:record.contract.courseMode},contract:record.contract,assumptions:record.assumptions,evidence:record.evidence,unresolved:record.unresolved};
 const generator=new AiContractGenerator({complete:async(request)=>{requests.push(request);if(requests.length===1){snapshot=createPromptSnapshot(ACCEPTED_PROMPTS);input.seed.seed="MUTATED WHILE AWAITING";return "bad";}return JSON.stringify(envelope);}},source);
 const service=new SyllabusService({contractGenerator:generator} as any);
 await (service as any).runContractGenerator(input);
 expect(requests).toHaveLength(2);expect(new Set(hashes).size).toBe(1);expect(requests[1].user).not.toContain("MUTATED WHILE AWAITING");expect(requests[1].user).toContain("上一次输出被确定性校验拒绝");
});
it("nested legacy learning design and outline share the original bundle and input",async()=>{
 let snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS);const requests:any[]=[];const hashes:string[]=[];
 const source:PromptSource={capture:()=>snapshot,recordUse:async(s)=>{hashes.push(s.bundleHash);}};
 const input:any={userBrief:"original brief",references:[],base:null};const ctx:any=examplePromptContext("version-content");const outline={title:"demo",description:"demo course",teachingNorms:ctx.teachingNorms,versionBlueprints:[ctx.blueprint]};
 const generator=new AiOutlineGenerator({complete:async(request)=>{requests.push(request);if(requests.length===1){snapshot=createPromptSnapshot(ACCEPTED_PROMPTS);input.userBrief="changed";return JSON.stringify(ctx.learningDesign);}return JSON.stringify(outline);}},undefined,source);
 await generator.generate(input);expect(requests).toHaveLength(2);expect(new Set(hashes).size).toBe(1);expect(requests[1].user).toContain("original brief");expect(requests[1].user).not.toContain("学习者目标：changed");
});
it("judge JSON retry uses same request/config and still exactly two calls",async()=>{
 let snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS);const hashes:string[]=[];const requests:any[]=[];
 const source:PromptSource={capture:()=>snapshot,recordUse:async(s)=>{hashes.push(s.bundleHash);}};
 const generator=new AiAnswerJudge({complete:async(request)=>{requests.push(request);snapshot=createPromptSnapshot(ACCEPTED_PROMPTS);return requests.length===1?"bad":'{"verdict":"correct","feedback":"解释明确"}';}},source);
 expect((await generator.judge(examplePromptContext("answer-judge") as any)).verdict).toBe("correct");expect(requests).toHaveLength(2);expect(requests[1]).toEqual(requests[0]);expect(new Set(hashes).size).toBe(1);
});
it("editing permitted shared prose changes actual requests while schemas cannot change",()=>{
 const bundle=structuredClone(DEVELOPMENT_PROMPTS);bundle.texts["shared.teaching-style.guidance"]+=" 新增明确可见指导。";
 const request=compilePromptRequest("activity-draft",examplePromptContext("activity-draft"),createPromptSnapshot(bundle));expect(request.system).toContain("新增明确可见指导。");expect(JSON.parse(request.user).teachingStylePolicy).toContain("新增明确可见指导。");
 bundle.texts["shared.payload.schema"]="arbitrary schema";expect(()=>validatePromptBundle(bundle)).toThrow("Protected");
});
it.each(PROMPT_NODE_IDS)("malformed custom context is rejected before %s rendering",node=>{expect(()=>compilePromptRequest(node,{},createPromptSnapshot(DEVELOPMENT_PROMPTS))).toThrow();});
it("nested operation provenance joins both calls under one operation id",async()=>{
 const ids:Array<string|undefined>=[];const source:PromptSource={capture:()=>createPromptSnapshot(DEVELOPMENT_PROMPTS),recordUse:async(_s,_n,_r,o)=>{ids.push(o);}};
 const ctx:any=examplePromptContext("version-content");let calls=0;
 await new AiOutlineGenerator({complete:async()=>{calls++;return JSON.stringify(calls===1?ctx.learningDesign:{title:"demo",description:"demo",teachingNorms:ctx.teachingNorms,versionBlueprints:[ctx.blueprint]});}},undefined,source).generate({userBrief:"demo",base:null});
 expect(ids).toHaveLength(2);expect(ids[0]).toBe(ids[1]);
});
it("direct contract output preserves captured identity and seed across provider await",async()=>{
 const input:any=examplePromptContext("course-contract");const original=structuredClone(input);const record=await new FakeContractGenerator().generate(input);
 const envelope={intent:{subject:"demo",inferredGoals:[],inferredLearnerBoundary:[],inferredDomainMode:record.contract.courseMode},contract:record.contract,assumptions:record.assumptions,evidence:record.evidence,unresolved:record.unresolved};
 const generator=new AiContractGenerator({complete:async()=>{input.courseId="changed-course";input.seed.seed="changed-seed";return JSON.stringify(envelope);}});
 const result=await generator.generate(input);expect(result.courseId).toBe(original.courseId);expect(result.seed).toEqual(original.seed);
});
it.each(["activity-draft","activity-editor"] as const)("development %s actual four-field envelope cannot be edited or removed",node=>{
 const envelope='{ "activity": Activity, "questions": Question[], "coveredGoals": string[], "teachingSummary": string }';
 const original=DEVELOPMENT_PROMPTS;
 const key=Object.keys(original.texts).find(k=>k.startsWith(node+".system") && original.texts[k]!.includes(envelope))!;
 expect(key).toBeDefined();
 for(const replacement of ["",'{ "activity": Activity }']){const edited=structuredClone(original);edited.texts[key]=edited.texts[key]!.replace(envelope,replacement);expect(()=>validatePromptBundle(edited)).toThrow();}
});
it.each(["accepted","development"] as const)("%s assessment fixed root and conserved fields cannot be edited or removed",profile=>{
 const original=profile==="accepted"?ACCEPTED_PROMPTS:DEVELOPMENT_PROMPTS;
 const phrase="只输出完整合法的既有四字段JSON：activity、questions、coveredGoals、teachingSummary。activity全部正文、绑定、完成规则及身份必须原样保留；coveredGoals原值原序保留；questions数量、ID及顺序不变。只允许修订questions内容与teachingSummary，不添加字段、对象包装、说明、代码围栏或额外结束大括号。";
 const key=Object.keys(original.texts).find(k=>k.startsWith("activity-assessment.system") && original.texts[k]!.includes(phrase))!;
 expect(key).toBeDefined();
 for(const replacement of ["","可改全部字段"]){const edited=structuredClone(original);edited.texts[key]=edited.texts[key]!.replace(phrase,replacement);expect(()=>validatePromptBundle(edited)).toThrow();}
});
