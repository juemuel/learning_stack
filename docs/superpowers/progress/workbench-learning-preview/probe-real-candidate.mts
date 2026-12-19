import {writeFile} from 'node:fs/promises';
import {WorkbenchCandidateService} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/workbench-candidate-service.ts';
import {PromptFlowService} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-flow-service.ts';
const runtime='D:/proj/learning_stack/.learning-studio/cfa-adaptive';
const flows=await PromptFlowService.open({root:runtime+'/prompt-workbench',gateway:null,model:null});
const service=new WorkbenchCandidateService({runtimeRoot:runtime,flows});
const candidate=await service.candidate('flow-da243e40-aecd-4eae-9684-2b27f8debb5a');
await writeFile('D:/proj/learning_stack/docs/superpowers/progress/workbench-learning-preview/existing-real-candidate.json',JSON.stringify(candidate,null,2));
console.log(JSON.stringify({flowId:candidate.flowId,title:candidate.activityPayload.activity.title,blocks:candidate.activityPayload.activity.contentBlocks.length,questions:candidate.activityPayload.questions.length,publication:candidate.publication}));
