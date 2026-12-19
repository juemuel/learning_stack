import { examplePromptContext } from "../../../src/modules/prompts/prompt-examples.js";
import { createPromptSnapshot, DEVELOPMENT_PROMPTS, ACCEPTED_PROMPTS } from "../../../src/modules/prompts/prompt-bundle.js";
import { compilePromptRequest } from "../../../src/modules/prompts/prompt-compiler.js";
import { DEFAULT_FLOW_TRANSFERS } from "../../../src/modules/prompts/prompt-flow-transfers.js";
import type { AIGatewayRequest } from "../../../src/modules/ai/ai-gateway.js";
import { PROMPT_NODE_IDS } from "../../../src/shared/prompt-contracts.js";
export const fixtureDesign:any=structuredClone((examplePromptContext("activity-plan") as any).learningDesign);
fixtureDesign.competencyGoal+=" contract-marker";
export function firstJson(text:string):any {
 for(let start=0;start<text.length;start++){if(text[start]!=="{")continue;let depth=0,quoted=false,escaped=false;
  for(let i=start;i<text.length;i++){const ch=text[i];if(quoted){if(escaped)escaped=false;else if(ch==="\\")escaped=true;else if(ch==='"')quoted=false;}else if(ch==='"')quoted=true;else if(ch==="{")depth++;else if(ch==="}"&&--depth===0){try{return JSON.parse(text.slice(start,i+1));}catch{break;}}}
 }throw new Error("No complete fixture request JSON");
}
export function allJson(text:string):any[] {const output:any[]=[];while(text.includes("{")){try{const obj=firstJson(text);output.push(obj);const json=JSON.stringify(obj,null,2);const index=text.indexOf(json);if(index<0)break;text=text.slice(index+json.length);}catch{break;}}return output;}
export function payloadForContext(ctx:any,marker="draft-marker"):any {return {activity:{id:ctx.slot.slotId,title:ctx.slot.title,kind:"reading",purpose:ctx.slot.goal,contentBlocks:[{type:"prose",blockId:ctx.slot.slotId+"-body",paragraphs:[marker,...ctx.slot.requiredSections,ctx.slot.goal]}],questionBindings:[],completionRule:{type:"content-read"}},questions:[],coveredGoals:ctx.slot.requiredCoverage,teachingSummary:marker};}
export function recordingFlowGateway(options:{symbolic?:boolean;transform?:(node:string,payload:any,request:AIGatewayRequest)=>unknown}={}){
 const requests:AIGatewayRequest[]=[],nodes:string[]=[];
 const systems=new Map([DEVELOPMENT_PROMPTS,ACCEPTED_PROMPTS].flatMap(bundle=>{const snapshot=createPromptSnapshot(bundle);return PROMPT_NODE_IDS.map(id=>[compilePromptRequest(id,examplePromptContext(id),snapshot).system,id] as const);}));
 const gateway={complete:async(request:AIGatewayRequest):Promise<string>=>{
  const node=systems.get(request.system);if(!node)throw new Error("Unrecognized recording request");requests.push(structuredClone(request));nodes.push(node);let payload:any;
  if(node==="course-contract"||node==="learning-design"){const design=structuredClone(fixtureDesign);if(options.symbolic){design.courseMode="traditional-symbolic-learning";design.competencyGoal="能解释分类编码关系 contract-marker";design.competencyVerbs=["解释"];}
   design.grounding.userSources=["untrusted-model-label"];
   payload=node==="learning-design"?design:{intent:{subject:"fixture",inferredGoals:["learn"],inferredLearnerBoundary:[],inferredDomainMode:design.courseMode},contract:design,assumptions:[],evidence:[],unresolved:[]};
  } else if(node==="course-outline"){const design=firstJson(request.user);const blueprint:any=structuredClone((examplePromptContext("activity-plan") as any).blueprint);blueprint.title+=" outline-marker";blueprint.learningGoal=design.competencyGoal;
   payload={title:"原创录制测试",description:"隔离流程夹具",teachingNorms:{languageStyle:"简体中文",learningDesign:design,interactionRules:["先独立作答"],requiredContentSections:design.contentPolicy.requiredSections},versionBlueprints:[blueprint]};
  } else if(node==="activity-plan"){const ctx=JSON.parse(request.user);payload={slots:[{slotId:"fixture-slot",order:0,title:"plan-marker",goal:ctx.blueprint.learningGoal,dependsOn:[],requiredCoverage:[ctx.blueprint.learningGoal],requiredSections:ctx.learningDesign.contentPolicy.requiredSections}],requiredCoverage:[ctx.blueprint.learningGoal]};
  } else if(node==="activity-draft"){payload=payloadForContext(JSON.parse(request.user));}
  else if(node==="activity-editor"){const ctx=JSON.parse(request.user);payload=payloadForContext(ctx.context,"editor-marker");}
  else if(node==="activity-assessment"){payload=JSON.parse(request.user).edited;}
  else if(node==="version-content"){const design=allJson(request.user).find(o=>o.courseMode);const ctx:any=examplePromptContext("activity-draft");ctx.learningDesign=design;ctx.slot.requiredSections=design.contentPolicy.requiredSections;const activity=payloadForContext(ctx,"version-marker");activity.activity.questionBindings=[{bindingId:"fixture-binding",questionId:"fixture-question",placement:"activity-end",required:true,order:0}];activity.activity.completionRule={type:"required-questions-correct"};
   const question={id:"fixture-question",type:"single-choice",prompt:"请选择测试中给定的教学步骤。",feedback:{correct:"按给定步骤完成。",incorrect:"回顾给定步骤。"},knowledgePointIds:[],reviewable:false,choices:[{id:"a",text:"先解释再练习"},{id:"b",text:"跳过讲解"}],correctChoiceId:"a"};
   payload={activities:[activity.activity],questions:[question],summaryForNextVersion:"version-marker"};}
  else throw new Error("Fixture node excluded");
  return JSON.stringify(options.transform?options.transform(node,payload,request):payload);
 }};return {gateway,requests,nodes};
}
export function flowInput(overrides:any={}):any{return {clientRequestId:"recorded-"+Math.random(),flowKind:"adaptive-activity",startNodeId:"course-contract",promptBundle:structuredClone(DEVELOPMENT_PROMPTS),transferBundle:structuredClone(DEFAULT_FLOW_TRANSFERS),contextSource:"example",continuationMode:"first-slot-only",...overrides};}
export async function waitForFlow(service:any,id:string):Promise<any>{for(let i=0;i<1000;i++){const run=await service.get(id);if(!["queued","running"].includes(run.status))return run;await new Promise(r=>setTimeout(r,20));}throw new Error("Flow did not terminate");}
