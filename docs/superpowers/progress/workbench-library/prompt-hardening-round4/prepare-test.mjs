import {readFile,writeFile} from 'node:fs/promises';
const dir='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/prompt-hardening-round4/staged';
const file=dir+'/tests/prompts/progressive-checkpoints.test.ts';
const prior=await readFile(file,'utf8');
const tests=`
it.each([ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS].flatMap(bundle=>['activity-draft','activity-editor','activity-assessment'].map(node=>({bundle,node:node as 'activity-draft'|'activity-editor'|'activity-assessment',profile:bundle.baseProfile}))))('$profile / $node receives migrated reproducible operations and evidence-bounded extrapolation rules',async({bundle,node})=>{
 const {withProgressiveCheckpointGuidance}=await import('../../src/modules/prompts/activity-checkpoint-guidance.js');
 const before=structuredClone(bundle),migrated=withProgressiveCheckpointGuidance(bundle);
 const request=compilePromptRequest(node,examplePromptContext(node),createPromptSnapshot(migrated));
 expect(request.system).toContain('输入符号约定、初始状态、清除或重设残留参数');
 expect(request.system).toContain('影响结果的模式、单位与频率设置');
 expect(request.system).toContain('独立按实际算法复算，包括符号和单位');
 expect(request.system).toContain('计算结果、显示结果及其解释一致');
 expect(request.system).toContain('未核实精确按键或设备行为时');
 expect(request.system).toContain('可逐步验证的普通算术计算器操作');
 expect(request.system).toContain('不得声称特定型号按该步骤必得某结果');
 expect(request.system).toContain('不得将示例适用范围暗示为边界之外规律必不同或可能不同');
 expect(request.system).toContain('边界外的结论须由实际公式、已核实事实或反例支持');
 expect(request.system).toContain('只说明本次未演示的范围，不添加无依据的变化猜测');
 expect(bundle).toEqual(before);
 expect(withProgressiveCheckpointGuidance(migrated)).toEqual(migrated);
 expect({...migrated,texts:before.texts}).toEqual(before);
 for(const key of Object.keys(before.texts))if(!['activity-draft.system.guidance','activity-editor.system.guidance','activity-assessment.system.01.guidance'].includes(key))expect(migrated.texts[key]).toBe(before.texts[key]);
 if(node==='activity-assessment')expect(request.system).toContain('保持活动正文、题目数量、ID、顺序和绑定不变');
});

it('the reviewed device-operation flow keeps its original frozen prompt and execution hashes',async()=>{
 const snapshot=JSON.parse(await readFile('D:/proj/learning_stack/docs/superpowers/progress/workbench-library/flow-54bd0445-aaf9-4aa2-a499-4a5599b7ca4c/snapshot.json','utf8'));
 expect(createPromptSnapshot(snapshot.prepared.prompt.bundle).bundleHash).toBe(snapshot.prepared.prompt.bundleHash);
 expect(contentHash(snapshot.prepared)).toBe(snapshot.executionHash);
});
`;
const insertion=prior.indexOf('\nit.each(');
if(insertion<0)throw new Error('Missing test insertion anchor');
await writeFile(file,prior.slice(0,insertion)+tests+prior.slice(insertion));
