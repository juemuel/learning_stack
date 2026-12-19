import {readFile,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual as eq} from 'node:util';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course';
const parent=JSON.parse(await readFile(`${root}/round-3-attempt-1/ai-activity-editor.json`,'utf8'));
const evidence=JSON.parse(await readFile(`${root}/round-3/evidence.json`,'utf8'));
const run=evidence.run;
const step=id=>evidence.details.find(x=>x.record.templateStepId===id);
const editor=step('ai:activity-editor');
const final=step('activity-final-gate');
const context=JSON.parse(parent.input.originalRequest.user);
const p=final.output;
const checks={
 startAtEditor:run.startNodeId==='activity-editor',
 sameActualEditorInput:eq(editor.input,parent.input),
 sameOriginalFrozenRequest:eq(editor.input.originalRequest,parent.input.originalRequest),
 sameActualDraft:eq(editor.input.draft,parent.input.draft),
 upstreamSeededWithoutNewCalls:run.steps.slice(0,17).every(x=>x.status==='seeded'&&x.callStarted===null),
 finalGatePassed:final.gate?.ok===true,
 sameFrozenSlot:p.activity.id===context.slot.slotId,
 sameFrozenCoverage:eq(p.coveredGoals,context.slot.requiredCoverage),
 mandatoryQuestionsAreJudged:p.activity.questionBindings.filter(b=>b.required).every(b=>['single-choice','multiple-choice','short-answer'].includes(p.questions.find(q=>q.id===b.questionId)?.type)),
 allCalledAIHaveRaw:run.steps.filter(s=>s.callStarted).every(s=>typeof step(s.templateStepId)?.raw==='string'),
 noSemanticPassClaim:run.validation.semantic==='not-run',
};
const result={parentFlowId:parent.flowId,flowId:run.flowId,checks,ok:Object.values(checks).every(Boolean)};
await writeFile(`${root}/round-3/lineage-audit.json`,JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
