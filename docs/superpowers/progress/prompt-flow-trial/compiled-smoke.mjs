import { buildServer } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/.superpowers/prompt-flow-trial/isolated-server/server/app.js';
import { FileCourseCatalog } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/.superpowers/prompt-flow-trial/isolated-server/modules/catalog/file-course-catalog.js';
const app=await buildServer({catalog:new FileCourseCatalog('D:/proj/learning_stack/data'),runtimeRoot:'D:/proj/learning_stack/.learning-studio/prompt-flow-compiled-smoke',promptTrialGateway:null,contractGenerator:null,outlineGenerator:null,versionGenerator:null,adaptiveGenerator:null,answerJudge:null});
try {
  const flowResponse=await app.inject({method:'GET',url:'/api/prompt-workbench/flow-workspace'});
  if(flowResponse.statusCode!==200)throw new Error('Compiled flow workspace: '+flowResponse.statusCode);
  const workspace=flowResponse.json();
  const promptResponse=await app.inject({method:'GET',url:'/api/prompt-workbench'});
  const prompt=promptResponse.json();
  const response=await app.inject({method:'POST',url:'/api/prompt-workbench/flow-preview',payload:{flowKind:'adaptive-activity',startNodeId:'course-contract',promptBundle:prompt.active.bundle,transferBundle:workspace.active.bundle,contextSource:'example',continuationMode:'first-slot-only'}});
  if(response.statusCode!==200)throw new Error('Compiled flow preview: '+response.statusCode+' '+response.body);
  const preview=response.json();
  console.log(JSON.stringify({cwd:process.cwd(),source:'compiled-server',flowWorkspaceStatus:flowResponse.statusCode,previewStatus:response.statusCode,configHash:workspace.active.transferHash,maxAICalls:preview.maxAICalls,steps:preview.steps.length,providerConfigured:workspace.provider.configured},null,2));
} finally {await app.close();}
