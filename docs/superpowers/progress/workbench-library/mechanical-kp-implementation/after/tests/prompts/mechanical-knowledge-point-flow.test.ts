import {afterEach,expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PromptFlowService} from '../../src/modules/prompts/prompt-flow-service.js';
import {recordingFlowGateway,flowInput,waitForFlow} from './fixtures/prompt-flow-fixtures.js';
const roots:string[]=[];
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true,maxRetries:10})));});
it.each([false,true])('workbench %s retains raw tags and final normalization audit before unchanged gate',async symbolic=>{
 const recording=recordingFlowGateway({symbolic,transform:(node,payload)=>{
  if(node==='activity-draft'||node==='activity-editor')payload.questions=[{id:'tagged',type:'single-choice',prompt:'观察示例，哪个说明正确？',choices:[{id:'a',text:'依指定规则分类'},{id:'b',text:'任意猜测'}],correctChoiceId:'a',feedback:{correct:'规则正确',incorrect:'请回看规则'},knowledgePointIds:['中'],reviewable:true}];
  if(node==='activity-draft'||node==='activity-editor')payload.activity.questionBindings=[{bindingId:'bound',questionId:'tagged',placement:'activity-end',required:true,order:0}],payload.activity.completionRule={type:'required-questions-correct'};
  return payload;
 }});
 const root=await mkdtemp(join(tmpdir(),'mechanical-flow-'));roots.push(root);
 const service=await PromptFlowService.open({root,gateway:recording.gateway,model:'recorded'}),initial=await service.start(flowInput()),run=await waitForFlow(service,initial.flowId);
 expect(run.status).toBe('succeeded');expect(run.actualAICalls).toBe(symbolic?6:5);
 const details=await Promise.all(run.steps.filter(s=>s.status==='succeeded').map(s=>service.step(run.flowId,s.stepId)));
 const editor=details.find(s=>s.record.templateStepId==='ai:activity-editor')!;
 expect(JSON.parse(editor.raw!).questions[0].knowledgePointIds).toEqual(['中']);
 const normalized=details.find(s=>s.record.templateStepId==='activity-normalize')!;
 expect(normalized.normalization).toEqual([{path:'questions[0].knowledgePointIds[0]',from:'中',to:'kp-utf8-e4b8ad'}]);
 expect((normalized.output as any).questions[0].knowledgePointIds).toEqual(['kp-utf8-e4b8ad']);
 expect(run.validation).toMatchObject({structural:'passed',deterministic:'passed',semantic:'not-run'});
 if(symbolic){const conserved=details.find(s=>s.record.templateStepId==='assessment-conservation')!;expect((conserved.output as any).questions[0].knowledgePointIds).toEqual(['中']);}
});
