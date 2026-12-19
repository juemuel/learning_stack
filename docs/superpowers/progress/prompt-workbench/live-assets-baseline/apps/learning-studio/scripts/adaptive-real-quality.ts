/** Opt-in real AI quality experiment. Manual teaching inputs; plans/bodies are real provider outputs. */
import { mkdtemp, writeFile, appendFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { simulatedAnswers, prepareQualityOutput, recordAndAssertSimulatedJudgment, assertQualityRequestAllowed, qualityGenerationWaitBudget, parseQualityResponse } from './adaptive-real-quality-inputs.js';
import { buildServer } from '../src/server/app.js';
import { loadDotEnvFile } from '../src/server/config.js';
import { HttpAIGateway, aiGatewayConfigFromEnv, type AIGatewayRequest } from '../src/modules/ai/ai-gateway.js';
import { AIAdaptiveGenerator } from '../src/modules/adaptive/ai-adaptive-generator.js';
import { validatePlan, validateActivity } from '../src/modules/adaptive/adaptive-quality-gate.js';
import type { ActivityContext, PlanContext } from '../src/modules/adaptive/adaptive-generator.js';
import { AdaptiveStore } from '../src/modules/adaptive/adaptive-store.js';
import type { ContractGenerator } from '../src/modules/syllabus/contract-generator.js';
import type { OutlineGenerator } from '../src/modules/syllabus/outline-generator.js';
import type { LearningDesignContract } from '../src/shared/syllabus-contracts.js';

const output = resolve(process.argv[3] ?? 'D:/proj/learning_stack/docs/superpowers/quality/2026-10-08-adaptive-real/baseline');
await prepareQualityOutput(output);
loadDotEnvFile('D:/proj/learning_stack/apps/learning-studio/.env');
const config = aiGatewayConfigFromEnv(process.env);
if (!config) throw new Error('Real AI configuration missing');
const runtimeRoot = await mkdtemp(join(tmpdir(), 'adaptive-real-quality-'));
const samplingConfig = { ...config, timeoutMs: Math.max(config.timeoutMs ?? 30000, 180000) };
const gateway = new HttpAIGateway(samplingConfig);
let calls = 0;
const nextGenerationAllowed = new Map<string, { ready: Promise<boolean>; release: (valid: boolean) => void }>();
const capture = { async complete(request: AIGatewayRequest) {
  const { phase, context: requested } = await assertQualityRequestAllowed(request, nextGenerationAllowed);
  if (calls >= 12) throw new Error('Experiment request pacing limit reached; no network call sent');
  const n = ++calls;
  const stem = `request-${String(n).padStart(2, '0')}`;
  const hash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  await writeFile(join(output, `${stem}.input.json`), JSON.stringify(request, null, 2));
  const start = Date.now();
  try {
    const raw = await gateway.complete(request);
    await writeFile(join(output, `${stem}.raw.txt`), raw);
    try {
      const input = requested;
      const parsed = parseQualityResponse(raw);
      const history = (phase === 'plan' ? [] : (input as ActivityContext).history) as ActivityContext['history'];
      const previous = await Promise.all(history.map(async h => h.source.kind === 'activity-snapshot' ? store.readActivity(h.source.runId, h.source.activitySnapshotId) : null));
      const gate = phase !== 'plan' ? await validateActivity(input as ActivityContext, parsed, { published: previous.filter(p => p !== null) }) : validatePlan(input as PlanContext, parsed);
      await writeFile(join(output, `${stem}.gate.json`), JSON.stringify({phase,stage:"raw-before-compile",...(gate.ok ? { ok:true, semantic:gate.semantic } : gate)}, null, 2));
    } catch { await writeFile(join(output, `${stem}.gate.json`), JSON.stringify({ok:false, phase, stage:'diagnostic parse or validation failed'})); }
    await appendFile(join(output, 'calls.jsonl'), JSON.stringify({ n, phase, model: config.model, hash, milliseconds: Date.now()-start, status: 'received', bytes: Buffer.byteLength(raw) })+'\n');
    console.log(JSON.stringify({ n, phase, model: config.model, milliseconds: Date.now()-start, status: 'received' }));
    return raw;
  } catch (error) {
    const reason = error instanceof Error ? error.name + ': ' + error.message : 'unknown';
    await appendFile(join(output, 'calls.jsonl'), JSON.stringify({ n, phase, model: config.model, hash, milliseconds: Date.now()-start, status: 'failed', reason })+'\n');
    console.log(JSON.stringify({ n, phase, milliseconds: Date.now()-start, status: 'failed', reason }));
    throw error;
  }
}};
const goal = '能把不同时间点的现金流换算到同一时点，计算单笔现金流现值和未来值，并解释两年复利与单利的差额来源。';
const contract: LearningDesignContract = {
  courseMode: 'generic-course', learnerLevel: 'CFA Level I 入门；懂四则运算，首次接触TVM',
  competencyGoal: goal, competencyVerbs: ['计算','解释','比较'],
  progression: [
    { stage: 'Step 1：货币时间价值', purpose: '今天100元与一年后105元的同一时点比较；PV、FV、r、N定义；一期FV和PV互逆；利率与期数单位一致', expectedEvidence: ['能在不同于例题的现金流上独立计算一期现值并解释折现'] },
    { stage: 'Step 2：复利', purpose: '承接Step 1逐年余额；100元5%两年105到110.25；单利110对比；利息上的利息0.25；指数含义；另用新参数进行迁移，不提前解答迁移检查点；第三期小实验逐期展开', expectedEvidence: ['独立用全新数值计算两年FV并选择正确解释单复利差额来源'] }
  ],
  learningUnit: { label: 'V2 前两步质量对照', rationale: '对应原HTML前两个Step，每个Step一个Activity', expectedScope: '严格只有两个Activity，Step 1 TVM→Step 2复利；不生成后续Quant章节' },
  assessment: { purpose: '确认独立计算与经济含义理解', formats: ['single-choice','short-answer'], relationshipPattern: 'anchored-and-activity-end', feedbackMode: 'rule' },
  contentPolicy: { requiredSections: ['概念讲解','示例','小结','小实验'], optionalSections: ['误区','参数表','迁移练习'], excludedSections: [], loadRules: [] },
  interactionPolicy: { pacing: 'stepwise', attemptBeforeFeedback: true, progressionRule: '当前Activity必做检查点答对后生成下一个Activity；不泄露检查点答案' },
  masteryPolicy: { completionEvidence: ['activity-completion'], masteryEvidence: ['new-case-application'], reviewTrigger: 'incorrect-or-low-confidence', promotionRule: 'completion-does-not-imply-mastery' },
  grounding: { userSources: [], authorityBoundary: '对照原HTML教学范围；仅考试学习，不构成投资建议；不陈述未经核验考试权重', freshnessRequirement: 'TVM数学稳定，无需时效内容' }
};
const contractGenerator: ContractGenerator = { async generate(input) { return {
  courseId: input.courseId, seed: input.seed, draftRevision: input.draftRevision, contract,
  assumptions: [], evidence: [{ rulePath: 'competencyGoal', source: 'seed', note: '人工输入的对照教学契约，正文不由人工生成' }], unresolved: [], updatedAt: new Date().toISOString()
}; }};
const outlineGenerator: OutlineGenerator = { async generate() { return {
  title: 'CFA V2 TVM→复利 · 真实AI两步质量对照', description: '对照原HTML前两Step，人工教学契约/大纲；Activity规划及正文均为真实AI。',
  teachingNorms: { languageStyle: '简体中文，英文术语首次给中文解释，面向入门学习者', learningDesign: contract,
    interactionRules: ['严格两个Activity：TVM、复利；沿用前步参数和概念；完整数值推导与单位；示例与检查点使用不同参数；不给检查点标准答案', '每步包括具体故事、参数表、公式、逐步例题、迁移检查点和小结；复利解释第二年计息基数与单利差额；不靠堆字数展开'], requiredContentSections: contract.contentPolicy.requiredSections },
  versionBlueprints: [{ id: 'v2', title: 'V2 前两步：TVM与复利', introduction: '从不同时间的钱如何比较，推进到逐年复利。', learningGoal: goal,
    scope: '严格两个活动，对应原HTML Step 1与Step 2；只讲单笔现金流TVM、一期折现与两年/三年复利及单利比较；不含年金、统计、债券或考试权重', estimatedStudyTime: '约20分钟', boundaries: { professional: ['仅考试学习，不构成投资建议'], safety: [], copyright: ['原创解释，不复制整份HTML'] } }]
}; }};
const app = await buildServer({ catalog: { scan: async()=>({courses:[],warnings:[],scannedAt:new Date().toISOString()}), getCourse:async()=>null,getLegacyAsset:async()=>null },
  runtimeRoot, webRoot: resolve('dist/web'), contractGenerator, outlineGenerator, adaptiveGenerator: new AIAdaptiveGenerator(capture), versionGenerator: null, answerJudge: null });
const base = await app.listen({host:'127.0.0.1',port:Number(process.argv[2]??4419)});
const store = new AdaptiveStore(runtimeRoot);
const request = async(path:string,body?:unknown,key?:string)=>{
  const response=await fetch(base+path,{method:body!==undefined||key?'POST':'GET',headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(body!==undefined||key)await appendFile(join(output,'http-transcript.jsonl'),JSON.stringify({path,status:response.status,requestBody:body,response:result})+'\n');
  if(!response.ok)throw new Error(`HTTP ${response.status}: ${JSON.stringify(result)}`);
  return result;
};
const branches:unknown[]=[];
await writeFile(join(output,'metadata.json'),JSON.stringify({source:'real AIAdaptiveGenerator / HttpAIGateway; manual contract and outline inputs; simulated answers clearly labeled',model:config.model,timeoutMs:samplingConfig.timeoutMs,runtimeRoot,base,createdAt:new Date().toISOString()},null,2));
async function ready(sessionId:string,count:number){
  const start=Date.now();
  while(Date.now()-start<qualityGenerationWaitBudget(samplingConfig.timeoutMs,count)){const view=await request(`/api/learning/sessions/${sessionId}`);if(view.activities.length>=count)return view;if(['failed','recovery-required'].includes(view.generation.status))throw new Error(`Generation ${JSON.stringify(view.generation)}`);await new Promise(r=>setTimeout(r,500));}
  throw new Error('Generation polling timeout');
}
console.log(JSON.stringify({real:true,model:config.model,keyPresent:!!config.apiKey,base,runtimeRoot,output}));
for(const wrong of (process.argv[4]==='wrong-only'?[true]:[false,true])) {
  const name=wrong?'wrong-then-correct':'correct-first';
  let evidenceGate: {ready:Promise<boolean>;release:(valid:boolean)=>void}|undefined;
  try {
    const seeded=await request('/api/authoring/contract/generate',{seed:`CFA TVM→复利两步质量对照 · ${name}`},`${name}-seed`);
    const courseId=seeded.courseId;
    const approved=await request(`/api/authoring/courses/${courseId}/contract/approve`,{expectedDraftRevision:0},`${name}-approve`);
    await request(`/api/authoring/courses/${courseId}/syllabus/generate`,{contractRevisionId:approved.contractRevisionId},`${name}-outline`);
    await request(`/api/authoring/courses/${courseId}/syllabus/activate`,{expectedCurrentSyllabusRevisionId:null,expectedDraftRevision:0,runtimeMode:'adaptive-activity'},`${name}-activate`);
    const run=(await store.listRuns()).find(r=>r.courseId===courseId)!;
    let release!: (valid:boolean)=>void;
    const validated = new Promise<boolean>(resolve=>{release=resolve});
    evidenceGate={ready:validated,release};nextGenerationAllowed.set(run.runId,evidenceGate);
    let view=await ready(run.sessionId,1);
    await writeFile(join(output,`${name}-step1.view.json`),JSON.stringify(view,null,2));
    const snapshot=await store.readActivity(run.runId,view.activitySources[0].source.activitySnapshotId);
    await writeFile(join(output,`${name}-step1.snapshot.json`),JSON.stringify(snapshot,null,2));
    if(!snapshot)throw new Error('Missing snapshot');
    for(const binding of snapshot.activity.questionBindings.filter(b=>b.required)){
      const q=snapshot.questions.find(q=>q.id===binding.questionId)!;
      const simulated=simulatedAnswers(q);
      const answer=simulated.correct;
      if(wrong){const wrongAnswer=simulated.wrong;
        const judged=await request(`/api/learning/sessions/${run.sessionId}/question-bindings/${binding.bindingId}/attempts`,{activitySnapshotId:snapshot.activitySnapshotId,answer:wrongAnswer},`${name}-${binding.bindingId}-wrong`);
        await recordAndAssertSimulatedJudgment(()=>appendFile(join(output,'simulated-attempts.jsonl'),JSON.stringify({name,source:'test driver reads private grader only; not real learner',question:q.prompt,simulationReason:simulated.reasoning,answer:wrongAnswer,selectedMeaning:q.type==='single-choice'?q.choices.find(c=>c.id===wrongAnswer)?.text:wrongAnswer,result:judged})+'\n'),judged,'incorrect');}
      const judged=await request(`/api/learning/sessions/${run.sessionId}/question-bindings/${binding.bindingId}/attempts`,{activitySnapshotId:snapshot.activitySnapshotId,answer},`${name}-${binding.bindingId}-correct`);
      await recordAndAssertSimulatedJudgment(()=>appendFile(join(output,'simulated-attempts.jsonl'),JSON.stringify({name,source:'test driver reads private grader only; not real learner',question:q.prompt,answer,result:judged})+'\n'),judged,'correct');
    }
    if(snapshot.activity.completionRule.type==='content-read')await request(`/api/learning/sessions/${run.sessionId}/activities/${snapshot.activity.id}/complete`,{activitySnapshotId:snapshot.activitySnapshotId},`${name}-read`);
    evidenceGate.release(true);
    view=await ready(run.sessionId,2);
    await writeFile(join(output,`${name}-step2.view.json`),JSON.stringify(view,null,2));
    const next=await store.readActivity(run.runId,view.activitySources[1].source.activitySnapshotId);
    await writeFile(join(output,`${name}-step2.snapshot.json`),JSON.stringify(next,null,2));
    branches.push({name,courseId,sessionId:run.sessionId,runId:run.runId,url:`${base}/learn/courses/${courseId}/versions/v2`,status:'generated',planned:view.slots.length});
  } catch(error){evidenceGate?.release(false);branches.push({name,status:'failed',reason:error instanceof Error?error.message:String(error)});}
  await writeFile(join(output,'branches.json'),JSON.stringify(branches,null,2));
  await writeFile(join(output,'jobs.json'),JSON.stringify((await Promise.all((await store.listRuns()).map(run=>store.listJobs(run.runId)))).flat(),null,2));
  await writeFile(join(output,'summary.json'),JSON.stringify({realRequests:calls,model:config.model,branches,updatedAt:new Date().toISOString()},null,2));
  const allJobs=(await Promise.all((await store.listRuns()).map(run=>store.listJobs(run.runId)))).flat();
  const normalizations=[];
  for(const job of allJobs)for(let attempt=1;attempt<=job.attemptNo;attempt++){
    try {normalizations.push({jobId:job.jobId,attempt,...JSON.parse(await readFile(join(runtimeRoot,'adaptive-diagnostics',job.jobId,attempt+'.normalization.json'),'utf8'))});}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  }
  await writeFile(join(output,'normalizations.json'),JSON.stringify(normalizations,null,2));
  console.log(JSON.stringify(branches[branches.length-1]));
}
console.log(JSON.stringify({samplingComplete:true,realRequests:calls,branches}));
process.on('SIGINT',()=>void app.close().then(()=>process.exit(0)));
process.on('SIGTERM',()=>void app.close().then(()=>process.exit(0)));
