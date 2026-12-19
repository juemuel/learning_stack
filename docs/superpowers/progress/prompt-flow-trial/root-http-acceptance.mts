import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {buildServer} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/server/app.js';
import {FileCourseCatalog} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/catalog/file-course-catalog.js';
import {recordingFlowGateway} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/tests/prompts/fixtures/prompt-flow-fixtures.js';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial';
const runtime=evidence+'/root-http-runtime-'+Date.now();
const recording=recordingFlowGateway();
const app=await buildServer({catalog:new FileCourseCatalog('D:/proj/learning_stack/data'),runtimeRoot:runtime,contractGenerator:null,outlineGenerator:null,versionGenerator:null,adaptiveGenerator:null,answerJudge:null,promptTrialGateway:recording.gateway,promptTrialModel:'explicit-recording-http-acceptance'});
const prefix='/api/prompt-workbench';
async function json(method:any,url:string,payload?:unknown,status=200){const response=await app.inject({method,url,payload});assert.equal(response.statusCode,status,response.body);return response.json();}
async function terminal(id:string){for(let n=0;n<400;n++){const r=await json('GET',prefix+'/flows/'+id);if(!['queued','running'].includes(r.status))return r;await new Promise(r=>setTimeout(r,50));}throw Error('Actual flow still running at timeout');}
try{
 const prompts=await json('GET',prefix);const ws=await json('GET',prefix+'/flow-workspace');
 const base={flowKind:'adaptive-activity',startNodeId:'course-contract',promptBundle:prompts.active.bundle,transferBundle:ws.active.bundle,contextSource:'example',continuationMode:'first-slot-only'};
 const preview=await json('POST',prefix+'/flow-preview',base);assert.equal(preview.maxAICalls,6);assert.equal(preview.versionCount,null);assert.equal(recording.requests.length,0);
 const started=await json('POST',prefix+'/flows',{...base,clientRequestId:'root-http-default'},202);const full=await terminal(started.flowId);assert.equal(full.status,'succeeded',JSON.stringify(full.error));assert.equal(full.actualAICalls,5);assert.equal(recording.requests.length,5);assert.equal(full.validation.semantic,'not-run');
 const outline=full.steps.find((s:any)=>s.nodeId==='course-outline'&&s.kind==='ai');const defaultDetail=await json('GET',prefix+'/flows/'+full.flowId+'/steps/'+outline.stepId);assert.equal(typeof defaultDetail.raw,'string');
 const middleBody={...base,startNodeId:'activity-editor'};const middlePreview=await json('POST',prefix+'/flow-preview',middleBody);assert.equal(middlePreview.maxAICalls,1);assert.ok(middlePreview.startContext.originalRequest);assert.ok(middlePreview.startContext.draft);
 const customPreview=await json('POST',prefix+'/flow-preview',{...middleBody,contextSource:'custom',startContext:middlePreview.startContext});assert.deepEqual(customPreview.startContext,middlePreview.startContext);
 const middle=await terminal((await json('POST',prefix+'/flows',{...middleBody,clientRequestId:'root-http-editor'},202)).flowId);assert.equal(middle.status,'succeeded');assert.equal(middle.actualAICalls,1);assert.equal(recording.requests.length,6);
 const changed=structuredClone(ws.active.bundle);changed.steps['outline-input-transfer'].safeOps[0]={op:'map-field',target:'userBrief',source:'flow.contract',pointer:'/competencyGoal'};
 const mapped=await terminal((await json('POST',prefix+'/flows',{...base,transferBundle:changed,clientRequestId:'root-http-mapped'},202)).flowId);assert.equal(mapped.status,'succeeded');assert.equal(mapped.actualAICalls,5);assert.equal(recording.requests.length,11);
 const mappedOutline=mapped.steps.find((s:any)=>s.nodeId==='course-outline'&&s.kind==='ai');const mappedDetail=await json('GET',prefix+'/flows/'+mapped.flowId+'/steps/'+mappedOutline.stepId);assert.notEqual(defaultDetail.request.user,mappedDetail.request.user);assert.ok(mappedDetail.request.user.includes('contract-marker'));
 const transfer=mapped.steps.find((s:any)=>s.templateStepId==='outline-input-transfer');const transferDetail=await json('GET',prefix+'/flows/'+mapped.flowId+'/steps/'+transfer.stepId);assert.ok(transferDetail.output.changes.some((c:any)=>c.source==='flow.contract'&&c.pointer==='/competencyGoal'));
 const replay=await json('POST',prefix+'/flows',{...base,clientRequestId:'root-http-default'},202);assert.equal(replay.flowId,full.flowId);assert.equal(recording.requests.length,11);
 const summary={realAI:false,formalGeneratorsDisabled:true,runtime,actualGatewayCalls:recording.requests.length,default:{flowId:full.flowId,calls:full.actualAICalls,status:full.status,validation:full.validation,rawPreserved:typeof defaultDetail.raw==='string',skipped:full.steps.filter((s:any)=>s.status==='skipped').map((s:any)=>({id:s.templateStepId,reason:s.reason}))},editor:{flowId:middle.flowId,calls:middle.actualAICalls,completeExampleCustomRoundTrip:true},mapped:{flowId:mapped.flowId,calls:mapped.actualAICalls,actualRequestChanged:true,recordedChanges:transferDetail.output.changes},sameKeyReplayZeroExtraCalls:true};
 await writeFile(evidence+'/root-http-acceptance.json',JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary,null,2));
}finally{await app.close();}
