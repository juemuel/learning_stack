import { AiLearningDesignGenerator } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/syllabus/ai-learning-design-generator.ts';
import { flowExample, prepareFlow, previewTransfers } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-flow-input.ts';
import { createPromptSnapshot, DEVELOPMENT_PROMPTS } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-bundle.ts';
import { DEFAULT_FLOW_TRANSFERS } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-flow-transfers.ts';
import { PromptFlowService } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-flow-service.ts';
import { recordingFlowGateway, waitForFlow } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/tests/prompts/fixtures/prompt-flow-fixtures.ts';
import { mkdtemp } from 'node:fs/promises';

const snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS);
const design=flowExample('activity-plan',snapshot).learningDesign;
let release!:(raw:string)=>void;
let entered!:()=>void;
const seen=new Promise<void>(r=>entered=r);
const response=new Promise<string>(r=>release=r);
let sent='';
const generator=new AiLearningDesignGenerator({complete:async request=>{sent=request.user;entered();return response;}});
const input={userBrief:'Original review test',references:[{label:'ORIGINAL_REFERENCE',content:'Original reference content'}],current:null};
const pending=generator.generate(input);
await seen;
input.references[0]!.label='MUTATED_AFTER_CALL';
release(JSON.stringify(design));
const result=await pending;
console.log(JSON.stringify({probe:'formal-source-label-freezing',requestContainsOriginal:sent.includes('ORIGINAL_REFERENCE'),requestContainsMutated:sent.includes('MUTATED_AFTER_CALL'),resultSourceLabels:result.grounding.userSources}));

const base={flowKind:'adaptive-activity',startNodeId:'activity-editor',promptBundle:DEVELOPMENT_PROMPTS,transferBundle:DEFAULT_FLOW_TRANSFERS,contextSource:'example',continuationMode:'first-slot-only'} as const;
const prepared=prepareFlow(base);
const preview=previewTransfers(prepared);
console.log(JSON.stringify({probe:'preview-full-seed',contextKeys:Object.keys(prepared.context),previewIsArray:Array.isArray(preview),previewContainsOriginalRequest:JSON.stringify(preview).includes('originalRequest'),previewContainsDraft:JSON.stringify(preview).includes('"draft"')}));

const compat=flowExample('version-content',snapshot);
delete compat.identity;
compat.learningDesign=structuredClone(compat.learningDesign);
compat.learningDesign.competencyGoal='能计算复利终值并解释变化，独立冲突契约';
try { prepareFlow({...base,flowKind:'compat-version',startNodeId:'version-content',contextSource:'custom',startContext:compat}); console.log(JSON.stringify({probe:'compat-conflicting-contract',accepted:true})); }
catch(e) { console.log(JSON.stringify({probe:'compat-conflicting-contract',accepted:false,message:(e as Error).message})); }
const root=await mkdtemp('D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/review-probe-runtime-');
const rec=recordingFlowGateway();
const service=await PromptFlowService.open({root,gateway:rec.gateway,model:'review-recording-only'});
const initial=await service.start({...base,clientRequestId:'review-conflicting-compat',flowKind:'compat-version',startNodeId:'version-content',contextSource:'custom',startContext:compat});
const final=await waitForFlow(service,initial.flowId);
console.log(JSON.stringify({probe:'compat-conflicting-contract-execution',actualAICalls:final.actualAICalls,recordedCalls:rec.nodes.length,status:final.status,validation:final.validation}));
