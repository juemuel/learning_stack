import { readFile, writeFile } from 'node:fs/promises';
import { materializeContractDraft } from 'C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/syllabus/ai-contract-generator.ts';
import { runContractQualityGate } from 'C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/syllabus/contract-quality-gate.ts';
async function main() {
 const base = 'D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-zhouyi';
 const record = JSON.parse(await readFile(base+'/user-input-failure-a7769846/contract-materialize-and-gate.json','utf8'));
 const before = JSON.stringify(record.input.decoded);
 const draft = materializeContractDraft(record.input.decoded,record.input.context);
 const gate = runContractQualityGate({draft});
 const invalid = structuredClone(record.input.decoded);
 invalid.evidence[0].rulePath = 'contract.contentPolicy.nonexistent';
 const invalidDraft = materializeContractDraft(invalid, record.input.context);
 const rejected = runContractQualityGate({draft:invalidDraft});
 const result = {kind:'offline-real-response-replay',aiCalls:0,originalFlowId:record.flowId,gate,changes:draft.evidencePathNormalization,originalUnchanged:before===JSON.stringify(record.input.decoded),unknownFieldGate:rejected};
 await writeFile(base+'/contract-path-adapter-replay.json',JSON.stringify(result,null,2));
 console.log(JSON.stringify(result));
 if(!gate.ok || rejected.ok || !result.originalUnchanged || result.changes?.length!==4) process.exitCode=1;
}
main();
