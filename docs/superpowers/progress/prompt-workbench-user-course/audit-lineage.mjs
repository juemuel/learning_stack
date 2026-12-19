import {readFile,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
const round=process.argv[2];
if(!/^round-[123]$/.test(round??''))throw Error('Provide round-1, round-2 or round-3');
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course/'+round;
const evidence=JSON.parse(await readFile(root+'/evidence.json','utf8'));
const step=id=>evidence.details.find(item=>item.record.templateStepId===id);
const draft=step('ai:activity-draft');
const editor=step('ai:activity-editor');
const contract=step('contract-materialize-and-gate')?.output?.contract;
const outline=step('outline-check')?.output;
const plan=step('plan-gate')?.output;
const final=step('activity-final-gate');
const checks={
 simpleUserBrief:step('ai:course-contract')?.input?.seed?.seed==='我想从零学会做清晰的工作汇报，请循序渐进地教我。',
 noUserReference:step('ai:course-contract')?.input?.seed?.references?.length===0,
 userBriefCarriedToOutline:step('ai:course-outline')?.input?.userBrief===step('ai:course-contract')?.input?.seed?.seed,
 outlineReceivesActualContract:isDeepStrictEqual(step('ai:course-outline')?.input?.approvedContract,contract),
 outlinePreservesContractTypes:isDeepStrictEqual(outline?.teachingNorms?.learningDesign,contract),
 planReceivesSelectedVersion:isDeepStrictEqual(step('ai:activity-plan')?.input?.blueprint,outline?.versionBlueprints?.[evidence.run.selections.version.index]),
 draftReceivesActualPlan:isDeepStrictEqual(draft?.input?.plan,plan),
 draftReceivesSelectedSlot:isDeepStrictEqual(draft?.input?.slot,plan?.slots?.[evidence.run.selections.slot.index]),
 editorReceivesFrozenDraftRequest:isDeepStrictEqual(editor?.input?.originalRequest,draft?.request),
 editorReceivesActualDraft:isDeepStrictEqual(editor?.input?.draft,step('decode:activity-draft')?.output),
 finalActivityMatchesSlot:final?.output?.activity?.id===draft?.input?.slot?.slotId,
 finalGatePassed:final?.gate?.ok===true,
 conditionalReviewTruth:step('assessment-condition')?.output?.required===false?step('ai:activity-assessment')?.record?.status==='skipped'&&!step('ai:activity-assessment')?.record?.callStarted:step('ai:activity-assessment')?.record?.status==='succeeded',
 allCalledAIHaveOriginalResponses:evidence.details.filter(item=>item.record.callStarted).every(item=>typeof item.raw==='string'&&item.raw.length>0&&item.responseHash),
 noSemanticReviewClaim:evidence.run.validation.semantic==='not-run'
};
await writeFile(root+'/lineage-audit.json',JSON.stringify({flowId:evidence.run.flowId,checks,ok:Object.values(checks).every(Boolean)},null,2));
console.log(JSON.stringify({flowId:evidence.run.flowId,checks,ok:Object.values(checks).every(Boolean)},null,2));
if(!Object.values(checks).every(Boolean))process.exitCode=1;
