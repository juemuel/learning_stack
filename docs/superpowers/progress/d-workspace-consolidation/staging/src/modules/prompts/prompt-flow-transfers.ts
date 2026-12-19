import { z } from "zod";
import defaults from "./defaults/flow-transfers.json" with {type:"json"};
import { contentHash } from "./prompt-bundle.js";
import { PromptWorkbenchError } from "./prompt-store.js";
import { userReferencesSchema } from "../syllabus/syllabus-schema.js";
import { contentSourceSchema } from "../../shared/adaptive-contracts.js";
import { FLOW_SAFE_OPS } from "./prompt-flow-registry.js";
import type { FlowTransferBundle,TransferTemplateId,FlowSelector,FlowProcessingResult } from "../../shared/prompt-flow-contracts.js";
export const DEFAULT_FLOW_TRANSFERS=defaults as FlowTransferBundle;
export const flowSelectorSchema=z.discriminatedUnion("kind",[z.object({kind:z.literal("index"),value:z.number().int().min(0)}).strict(),z.object({kind:z.literal("id"),value:z.string().min(1).max(128)}).strict()]);
export const flowSeedHistorySchema=z.object({previousSummaries:z.array(z.string()),history:z.array(z.object({source:contentSourceSchema,summary:z.string(),coveredGoals:z.array(z.string().min(1))}).strict())}).strict();
const operationSchema=z.union([z.object({op:z.literal("map-field"),target:z.string(),source:z.string(),pointer:z.string()}).strict(),z.object({op:z.enum(["select-version","select-slot"]),selector:flowSelectorSchema}).strict()]);
const configSchema=z.object({schemaVersion:z.literal(1),steps:z.record(z.string(),z.object({label:z.string().trim().min(1).max(200),safeOps:z.array(operationSchema)}).strict())}).strict();
export function validateFlowTransferBundle(value:unknown):FlowTransferBundle {
 const parsed=configSchema.safeParse(value);if(!parsed.success)throw new PromptWorkbenchError(400,"INVALID_FLOW_TRANSFERS",parsed.error.issues.map(i=>i.path.join(".")+": "+i.message).join("; "));
 const bundle=parsed.data;const keys=Object.keys(DEFAULT_FLOW_TRANSFERS.steps);
 if(Object.keys(bundle.steps).sort().join()!==keys.sort().join())throw new PromptWorkbenchError(400,"INVALID_FLOW_TRANSFERS","steps: fixed transfer key set required");
 for(const id of keys){const rules=FLOW_SAFE_OPS.filter(r=>r.templateStepId===id),ops=bundle.steps[id]!.safeOps;
  if(ops.length!==rules.length)throw new PromptWorkbenchError(400,"INVALID_FLOW_TRANSFERS","steps."+id+".safeOps: fixed operation count required");
  ops.forEach((op,index)=>{const rule=rules[index]!,path="steps."+id+".safeOps."+index;
   if(op.op!==rule.op)throw new PromptWorkbenchError(400,"INVALID_FLOW_TRANSFERS",path+".op: protected operation/order");
   if(op.op==="map-field"&&(op.target!==rule.target||!rule.sources.some(s=>s.source===op.source&&s.pointer===op.pointer)))throw new PromptWorkbenchError(400,"INVALID_FLOW_TRANSFERS",path+": unknown target/source/pointer");
  });
 }return structuredClone(bundle) as FlowTransferBundle;
}
export function selectFlowItem<T extends {id?:string;slotId?:string}>(items:T[],selector:FlowSelector):{item:T;index:number} {
 const index=selector.kind==="index"?selector.value:items.findIndex(i=>(i.id??i.slotId)===selector.value);
 if(index<0||index>=items.length)throw new PromptWorkbenchError(400,"FLOW_SELECTION_OUT_OF_RANGE","selector: selection is outside actual output");
 return {item:items[index]!,index};
}
export function processFlowTransfer(id:TransferTemplateId,bundle:FlowTransferBundle,input:unknown,deferred=false):FlowProcessingResult {
 const checked=validateFlowTransferBundle(bundle);const data=(input??{}) as Record<string,any>,output:Record<string,unknown>={},changes:FlowProcessingResult["changes"]=[],requiredSources:string[]=[];
 for(const op of checked.steps[id].safeOps){
  if(op.op==="map-field"){
   const rule=FLOW_SAFE_OPS.find(r=>r.templateStepId===id&&r.target===op.target)!,sourceRule=rule.sources.find(s=>s.source===op.source&&s.pointer===op.pointer)!;
   const source=op.source==="flow.seed"?data.seed:op.source==="flow.contract"?data.contract:op.source==="flow.seedHistory"?data.seedHistory:[];
   const value=op.pointer===""?source:source?.[op.pointer.slice(1)];
   if(value===undefined){if(deferred){requiredSources.push(op.source+op.pointer);continue;}throw new PromptWorkbenchError(400,"FLOW_TRANSFER_SOURCE_MISSING",id+": "+op.source+op.pointer);}
   const schema=sourceRule.type==="string"?z.string().min(1):sourceRule.type==="references"?userReferencesSchema:sourceRule.type==="summaries"?flowSeedHistorySchema.shape.previousSummaries:flowSeedHistorySchema.shape.history;
   const parsed=schema.safeParse(value);if(!parsed.success)throw new PromptWorkbenchError(400,"FLOW_TRANSFER_TYPE_FAILED",id+"."+op.target+": "+parsed.error.message);
   const explicitEmpty=op.source==="flow.seedHistory"&&data.seedHistorySource==="empty";
   const actualSource=explicitEmpty?(op.target==="previousSummaries"?"empty-summaries":"empty-history"):op.source;
   output[op.target]=structuredClone(value);changes.push({target:op.target,source:actualSource,pointer:explicitEmpty?"":op.pointer,value:structuredClone(value),valueHash:contentHash(value)});
  }else {const items=op.op==="select-version"?data.outline?.versionBlueprints:data.plan?.slots;
   if(!items){if(deferred){requiredSources.push(op.op==="select-version"?"flow.outline.versionBlueprints":"flow.plan.slots");continue;}throw new PromptWorkbenchError(400,"FLOW_TRANSFER_SOURCE_MISSING",id);}
   const selected=selectFlowItem(items,op.selector);output.selected=selected.item;output.index=selected.index;output.total=items.length;
   changes.push({target:"selected",source:op.op==="select-version"?"flow.outline":"flow.plan",pointer:"/"+selected.index,value:selected.item,valueHash:contentHash(selected.item)});
  }
 }return {templateStepId:id,status:requiredSources.length?"deferred":"computed",input:structuredClone(input),output:requiredSources.length?null:output,inputHash:contentHash(input),outputHash:requiredSources.length?null:contentHash(output),changes,requiredSources,warnings:[]};
}
