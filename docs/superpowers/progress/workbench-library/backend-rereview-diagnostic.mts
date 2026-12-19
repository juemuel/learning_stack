import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PromptFlowService} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-flow-service.ts';
import {WorkbenchCandidateService} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/workbench-candidate-service.ts';
import {WorkbenchLibraryService} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/workbench-library-service.ts';
import {recordingFlowGateway,flowInput,waitForFlow} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/tests/prompts/fixtures/prompt-flow-fixtures.ts';
const root=await mkdtemp(join(tmpdir(),'library-independent-review-')),recording=recordingFlowGateway(),flows=await PromptFlowService.open({root:join(root,'prompt-workbench'),gateway:recording.gateway,model:'offline-fixture'}),candidates=new WorkbenchCandidateService({runtimeRoot:root,flows}),library=new WorkbenchLibraryService({runtimeRoot:root,candidates:candidates.store});
const run=await flows.start(flowInput({contextSource:'custom',startContext:{courseId:'user-course',draftRevision:0,seed:{seed:'学习生活中的分类',references:[],source:'user'}}}));
await waitForFlow(flows,run.flowId);const candidate=await candidates.candidate(run.flowId),result=await candidates.publish(run.flowId,{clientRequestId:'diagnostic',title:'独立审阅隔离课程',expectedOutputHash:candidate.outputHash});
const initial=await library.origin(result.courseId),file=join(root,'adaptive',result.courseId,result.syllabusRevisionId,result.blueprintId,result.runId,'activities',result.activitySnapshotId,'manifest.json'),manifest=JSON.parse(await readFile(file,'utf8'));
manifest.teachingSummary='与冻结候选完全不同但 schema 合法的教学小结';await writeFile(file,JSON.stringify(manifest));
const altered={publication:(await library.publications(run.flowId)).publications[0],origin:await library.origin(result.courseId)};
manifest.teachingSummary=candidate.activityPayload.teachingSummary;await writeFile(file,JSON.stringify(manifest));
await writeFile(join(candidates.store.root,'reservations','f'.repeat(64)+'.json'),'{bad');
let isolation:any;try{isolation={status:200,publications:await library.publications(run.flowId)};}catch(e:any){isolation={status:e.status,code:e.code};}
const list=await library.list();console.log(JSON.stringify({initial,altered,unrelatedCorruptReservation:{isolatedPublications:isolation,healthyListPublication:list.records[0].publications[0]},offlineCalls:recording.nodes.length},null,2));
