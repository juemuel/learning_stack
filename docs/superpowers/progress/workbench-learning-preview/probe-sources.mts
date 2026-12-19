import {WorkbenchCandidateService} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/workbench-candidate-service.ts';
const readonlyFlows={bindSourceValidator(){}};
const service=new WorkbenchCandidateService({runtimeRoot:'D:/proj/learning_stack/.learning-studio/cfa-adaptive',flows:readonlyFlows as never});
console.log(JSON.stringify(await service.sources(),null,2));
