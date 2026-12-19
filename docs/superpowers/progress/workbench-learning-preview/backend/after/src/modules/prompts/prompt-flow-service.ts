import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { AIGateway } from "../ai/ai-gateway.js";
import type { FlowWorkspace,FlowPreviewInput,FlowPreview,FlowStartInput,FlowRun,FlowStepDetail,FlowSaveDraftInput,FlowActivateInput,FlowRestoreInput,FlowProcessingPreviewInput,FlowProcessingResult } from "../../shared/prompt-flow-contracts.js";
import { contentHash } from "./prompt-bundle.js";
import { PromptWorkbenchError } from "./prompt-store.js";
import { FLOW_REGISTRY,FLOW_ALLOWED_STARTS,FLOW_SAFE_OPS,FLOW_WORKFLOW_VERSION } from "./prompt-flow-registry.js";
import { FlowTransferConfig } from "./prompt-flow-transfer-config.js";
import { processFlowTransfer } from "./prompt-flow-transfers.js";
import { prepareFlow,previewTransfers } from "./prompt-flow-input.js";
import { PromptFlowStore } from "./prompt-flow-store.js";
import { initialFlowRun,FlowExecutor } from "./prompt-flow-executor.js";
interface OpenOptions {root:string;gateway:AIGateway|null;model:string|null;}
export class PromptFlowService {
 private sourceValidator:((input:FlowPreviewInput)=>Promise<void>)|null=null;
 bindSourceValidator(validate:(input:FlowPreviewInput)=>Promise<void>):void{this.sourceValidator=validate;}
 private async validateSource(input:FlowPreviewInput):Promise<void>{if(input.sourceRef){if(!this.sourceValidator)throw new PromptWorkbenchError(400,'INVALID_SOURCE_REF');await this.sourceValidator(input);}}
 snapshot(flowId:string){return this.store.snapshot(flowId);}
 private constructor(private readonly config:FlowTransferConfig,private readonly store:PromptFlowStore,private readonly gateway:AIGateway|null,private readonly model:string|null){}
 static async open(options:OpenOptions):Promise<PromptFlowService>{const config=new FlowTransferConfig(join(options.root,"flow-config"));await config.workspace();const store=new PromptFlowStore(join(options.root,"flows"));await store.recover();return new PromptFlowService(config,store,options.gateway,options.model);}
 async workspace():Promise<FlowWorkspace>{return structuredClone({registry:FLOW_REGISTRY,allowedStarts:FLOW_ALLOWED_STARTS,...await this.config.workspace(),safeOps:FLOW_SAFE_OPS,provider:{configured:this.gateway!==null,model:this.model},workflowVersion:FLOW_WORKFLOW_VERSION});}
 async saveDraft(input:FlowSaveDraftInput):Promise<FlowWorkspace>{await this.config.saveDraft(structuredClone(input));return this.workspace();}
 async activate(input:FlowActivateInput):Promise<FlowWorkspace>{await this.config.activate(structuredClone(input));return this.workspace();}
 async restore(input:FlowRestoreInput):Promise<FlowWorkspace>{await this.config.restore(structuredClone(input));return this.workspace();}
 async preview(input: FlowPreviewInput): Promise<FlowPreview> {
  await this.validateSource(input);const prepared = prepareFlow(input);
  return {
   flowKind: prepared.input.flowKind,
   startNodeId: prepared.input.startNodeId,
   promptHash: prepared.prompt.bundleHash,
   transferHash: prepared.transferHash,
   contextSource: prepared.input.contextSource,
   ...structuredClone(FLOW_REGISTRY[prepared.input.flowKind]),
   maxAICalls: prepared.maxAICalls,
   minAICalls: prepared.minAICalls,
   versionCount: prepared.selections.version.total,
   slotCount: prepared.selections.slot.total,
   selections: prepared.selections,
   // Complete validated seed; the browser can copy it into a custom preview.
   startContext: structuredClone(prepared.context),
   processedSeed: previewTransfers(prepared),
   warnings: prepared.warnings
  };
 }
 async processingPreview(input:FlowProcessingPreviewInput):Promise<FlowProcessingResult>{
 const copy=structuredClone(input);if(!["outline-input-transfer","version-select","plan-context-transfer","slot-select","activity-context-transfer"].includes(copy.templateStepId))throw new PromptWorkbenchError(400,"INVALID_FLOW_PROCESS","Only editable fixed transfer steps support processing preview");
 if(copy.inputSource==="custom"&&!Object.hasOwn(copy,"input"))throw new PromptWorkbenchError(400,"INVALID_FLOW_PROCESS","input: required custom input");if(copy.inputSource==="example"&&Object.hasOwn(copy,"input"))throw new PromptWorkbenchError(400,"INVALID_FLOW_PROCESS","input: example cannot carry custom input");
 const example={seed:{userBrief:"明确原创处理预览示例",references:[]},contract:{competencyGoal:"解释原创处理映射"},seedHistory:{previousSummaries:[],history:[]},outline:{versionBlueprints:[{id:"example-version"}]},plan:{slots:[{slotId:"example-slot"}]}};
 return processFlowTransfer(copy.templateStepId,copy.transferBundle,copy.inputSource==="example"?example:copy.input);
 }
 async start(input:FlowStartInput):Promise<FlowRun>{const copied=structuredClone(input);await this.validateSource(copied);
 if(typeof copied.clientRequestId!=="string"||!copied.clientRequestId.trim()||copied.clientRequestId.length>255)throw new PromptWorkbenchError(400,"INVALID_FLOW_REQUEST_ID");
 const {clientRequestId,...previewInput}=copied;const prepared=prepareFlow(previewInput),payloadHash=contentHash(copied),executionHash=contentHash(prepared),flowId="flow-"+randomUUID(),run=initialFlowRun(flowId,prepared,this.model,executionHash);
 const outcome=await this.store.reserve(clientRequestId,{prepared,payloadHash,executionHash},run,this.gateway!==null);
 if(outcome.created)queueMicrotask(()=>{void new FlowExecutor(this.store,this.gateway!,prepared,outcome.run).execute().catch(()=>{});});
 return structuredClone(outcome.run);
 }
 get(flowId:string):Promise<FlowRun>{return this.store.read(flowId);}
 step(flowId:string,stepId:string):Promise<FlowStepDetail>{return this.store.detail(flowId,stepId);}
}
