import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { buildServer } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/server/app.js';
import { FileCourseCatalog } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/catalog/file-course-catalog.js';
import { recordingFlowGateway } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/tests/prompts/fixtures/prompt-flow-fixtures.js';
const root = resolve('D:/proj/learning_stack/.learning-studio/prompt-config-layout-acceptance');
await mkdir(root, {recursive:true});
const recording = recordingFlowGateway();
const requests: unknown[] = [];
let malformedNextDraft = false;
let repairableNextDraft = false;
const gateway = {complete: async(request:any) => {
  requests.push(structuredClone(request));
  await new Promise(resolve => setTimeout(resolve, 12000));
  const raw = await recording.gateway.complete(request);
  if (malformedNextDraft && recording.nodes.at(-1) === 'activity-draft') {malformedNextDraft = false; return '这是明确的隔离错误原文，不是 JSON。';}
  if (repairableNextDraft && recording.nodes.at(-1) === 'activity-draft') {repairableNextDraft = false; const payload = JSON.parse(raw); delete payload.activity.completionRule; return JSON.stringify(payload); }
  return raw;
}};
const app = await buildServer({
  catalog:new FileCourseCatalog('D:/proj/learning_stack/data'), runtimeRoot:root,
  webRoot:'D:/proj/learning_stack/docs/superpowers/progress/prompt-config-layout/isolated-web',
  contractGenerator:null, outlineGenerator:null, versionGenerator:null, adaptiveGenerator:null, answerJudge:null,
  promptTrialGateway:gateway, promptTrialModel:'recording-config-layout-acceptance'
});
app.get('/api/acceptance/recording',async()=>({count:requests.length,nodes:recording.nodes,requests}));
app.post('/api/acceptance/fail-next-draft',async()=>{malformedNextDraft=true;return {armed:true};});
app.post('/api/acceptance/repairable-next-draft',async()=>{repairableNextDraft=true;return {armed:true};});
console.log(JSON.stringify({address:await app.listen({host:'127.0.0.1',port:4451}),runtimeRoot:root,realAI:false,courseGeneratorsDisabled:true}));
process.on('SIGTERM',async()=>{await app.close();process.exit(0);});
process.on('SIGINT',async()=>{await app.close();process.exit(0);});



