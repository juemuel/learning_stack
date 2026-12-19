import { validatePlan, validateActivity } from "../../src/modules/adaptive/adaptive-quality-gate.js";
import { AIAdaptiveGenerator, buildActivityRequest, buildPlanRequest } from "../../src/modules/adaptive/ai-adaptive-generator.js";
import { expect, it } from "vitest";
import { harness, activity } from "./adaptive-fixtures.js";
import type { ActivityContext } from "../../src/modules/adaptive/adaptive-generator.js";
async function context(): Promise<ActivityContext> {
  const h = await harness();
  const slot = { slotId: "a0", order: 0, title: "Interest", goal: h.context.blueprint.learningGoal, dependsOn: [], requiredCoverage: [h.context.blueprint.learningGoal], requiredSections: h.context.learningDesign.contentPolicy.requiredSections };
  return { ...h.context, runId: h.run.runId, plan: { planId: "plan-" + "1".repeat(16), identity: h.context.identity, slots: [slot], requiredCoverage: slot.requiredCoverage, inputHash: "1".repeat(64), generatedAt: "2026-10-08T00:00:00.000Z" }, slot, history: [], evidence: [], evidenceState: "unknown", remainingLoadBudget: {} };
}
it("plan gate rejects duplicate/forward slots and requires section allocation and goal coverage", async () => {
  const ctx = await context();
  const good = { slots: ctx.plan.slots, requiredCoverage: ctx.plan.requiredCoverage };
  expect(validatePlan(ctx, good).ok).toBe(true);
  for (const bad of [{ ...good, slots: [...good.slots, ...good.slots] }, { ...good, slots: [{ ...ctx.slot, dependsOn: ["later"] }] }, { ...good, requiredCoverage: [] }, { ...good, slots: [{ ...ctx.slot, requiredSections: [] }] }]) expect(validatePlan(ctx, bad).ok).toBe(false);
});
it("activity gate checks current slot, references, unbound questions, collisions and cumulative load", async () => {
  const ctx = await context();
  const good = activity(ctx);
  expect((await validateActivity(ctx, good)).ok).toBe(true);
  expect((await validateActivity(ctx, { ...good, activity: { ...good.activity, id: "other" } })).ok).toBe(false);
  expect((await validateActivity({ ...ctx, remainingLoadBudget: { "content-block-count": 0 } }, good)).ok).toBe(false);
  expect((await validateActivity(ctx, good, { published: [{ activity: { ...good.activity, id: "previous" }, questions: [] }] })).ok).toBe(false);
  const question = { id: "q", type: "short-answer", prompt: "Explain compound interest", accepted: { normalize: "trim", values: ["interest"] }, aiEnhanceFeedback: false, feedback: { correct: "Correct", incorrect: "Try again" }, knowledgePointIds: [], reviewable: true };
  expect((await validateActivity(ctx, { ...good, questions: [question] })).ok).toBe(false);
  const required = { ...good, activity: { ...good.activity, questionBindings: [{ bindingId: "b", questionId: "missing", placement: "activity-end", required: true, order: 0 }] } };
  expect((await validateActivity(ctx, required)).ok).toBe(false);
});
it("semantic review records not-run unless executed and rejects wrong derivation", async () => {
  const ctx = await context();
  const payload = activity(ctx);
  payload.activity.contentBlocks.push({ type: "formula", blockId: "wrong-compound", latex: "100(1+0.1)^2=120" });
  expect(await validateActivity(ctx, payload)).toMatchObject({ ok: true, semantic: "not-run" });
  expect((await validateActivity(ctx, payload, { semanticReviewer: async () => ({ ok: false, issues: ["121 derivation is wrong"] }) })).ok).toBe(false);
  expect(await validateActivity(ctx, payload, { semanticReviewer: async () => ({ ok: true, issues: [] }) })).toMatchObject({ ok: true, semantic: "passed" });
});
it("provider builds isolated current-slot request and captures raw before parsing", async () => {
  const ctx = await context();
  ctx.history = [{ source: { kind: "activity-snapshot", runId: ctx.runId, activitySnapshotId: "act-snap-" + "2".repeat(16) }, summary: "Concept term example derivation", coveredGoals: ["prior"] }];
  const withNotes = { ...ctx, unrelatedNotes: "secret" };
  const request = buildActivityRequest(withNotes);
  expect(request.user).toContain(ctx.slot.slotId);
  expect(request.user).toContain(ctx.contractRevisionId);
  expect(request.user).toContain("Concept term example derivation");
  expect(request.user).not.toContain("secret");
  expect(buildPlanRequest(ctx).user).not.toContain("remainingLoadBudget");
  const captured: string[] = [];
  const generator = new AIAdaptiveGenerator({ complete: async () => "malformed" }, async (raw: string) => { captured.push(raw); });
  await expect(generator.plan(ctx)).rejects.toThrow();
  expect(captured).toEqual(["malformed"]);
});
it("bounded raw capture keeps valid UTF-8 and fails before parsing oversized response", async () => {
  const h = await harness();
  const jobId = "adapt-job-" + "9".repeat(16);
  const generator = new AIAdaptiveGenerator({ complete: async () => "界".repeat(500000) }, (text: string) => h.store.captureRaw(jobId, 1, text));
  await expect(generator.plan(h.context)).rejects.toThrow("RAW_RESPONSE_TOO_LARGE");
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const raw = await readFile(join(h.root, "adaptive-diagnostics", jobId, "1.txt"));
  expect(raw.length).toBeLessThanOrEqual(1024 * 1024);
  expect(raw.toString("utf8").includes("\uFFFD")).toBe(false);
  expect(JSON.parse(await readFile(join(h.root, "adaptive-diagnostics", jobId, "1.json"), "utf8")).truncated).toBe(true);
});
it("same-run binding/question collisions reject but unrelated-run local IDs remain legal", async () => {
  const ctx = await context();
  const payload = activity(ctx);
  const q = { id: "q", type: "single-choice" as const, prompt: "A balance of 100 grows 10%. Which balance is correct?", choices: [{ id: "a", text: "110" }, { id: "b", text: "100" }], correctChoiceId: "a", feedback: { correct: "Correct", incorrect: "Add ten" }, knowledgePointIds: [], reviewable: true };
  payload.questions = [q];
  payload.activity.questionBindings = [{ bindingId: "bind", questionId: "q", required: true, placement: "activity-end", order: 0 }];
  payload.activity.completionRule = { type: "required-questions-correct" };
  const previous = { activity: { ...payload.activity, id: "earlier", contentBlocks: [{ type: "prose" as const, blockId: "earlier-body", paragraphs: ["Previously learned"] }] }, questions: [q] };
  expect((await validateActivity(ctx, payload)).ok).toBe(true);
  expect((await validateActivity(ctx, payload, { published: [previous] })).ok).toBe(false);
  previous.questions = [{ ...q, id: "other-q" }];
  previous.activity.questionBindings = [{ ...payload.activity.questionBindings[0]!, questionId: "other-q" }];
  expect((await validateActivity(ctx, payload, { published: [previous] })).ok).toBe(false);
  expect((await validateActivity({ ...ctx, runId: "run-" + "8".repeat(16) }, payload)).ok).toBe(true);
  expect((await validateActivity(ctx, { ...payload, activity: { ...payload.activity, answer: "a" } })).ok).toBe(false);
});
it("required explanation cannot pass on a bare keyword and cannot use AI grade upgrading", async () => {
  const ctx = await context();
  ctx.learningDesign.assessment.formats = ["short-answer"];
  const payload = activity(ctx);
  const q = { id: "q", type: "short-answer" as const, prompt: "Explain why interest compounds", accepted: { normalize: "trim" as const, values: ["interest"] }, aiEnhanceFeedback: false, feedback: { correct: "Correct", incorrect: "Explain the mechanism" }, knowledgePointIds: [], reviewable: true };
  payload.questions = [q];
  payload.activity.questionBindings = [{ bindingId: "b", questionId: "q", placement: "activity-end", required: true, order: 0 }];
  payload.activity.completionRule = { type: "required-questions-correct" };
  expect((await validateActivity(ctx, payload)).ok).toBe(false);
  q.accepted.values = ["Interest is added to principal and earns more interest."];
  q.aiEnhanceFeedback = true;
  expect((await validateActivity(ctx, payload)).ok).toBe(false);
  q.aiEnhanceFeedback = false;
  expect((await validateActivity(ctx, payload)).ok).toBe(true);
});
it("actual activity request includes both wrong and correct answers with their feedback", async () => {
  const ctx = await context();
  const common = {
    sessionId: "sess-" + "3".repeat(16),
    runId: ctx.runId,
    activitySnapshotId: "act-snap-" + "2".repeat(16),
    activityId: "previous",
    questionId: "compound-question",
    bindingId: "compound-binding",
    judgedBy: "rule" as const,
    submittedAt: "2026-10-08T00:00:00.000Z"
  };
  ctx.evidence = [
    { ...common, evidenceId: "evidence-" + "4".repeat(16), attemptId: "att-" + "4".repeat(16), answer: "100", result: "incorrect", feedback: "Include interest in the next year's principal." },
    { ...common, evidenceId: "evidence-" + "5".repeat(16), attemptId: "att-" + "5".repeat(16), answer: "121", result: "correct", feedback: "Correct: the balance earns interest again." }
  ];
  ctx.evidenceState = "known";
  const request = buildActivityRequest(ctx);
  const payload = JSON.parse(request.user);
  expect(payload.evidence.map((record: { answer: string; result: string; feedback: string }) => ({ answer: record.answer, result: record.result, feedback: record.feedback }))).toEqual([
    { answer: "100", result: "incorrect", feedback: "Include interest in the next year's principal." },
    { answer: "121", result: "correct", feedback: "Correct: the balance earns interest again." }
  ]);
  expect(payload.evidenceState).toBe("known");
});

it('plan request explains coverage set closure so real decomposed subgoals remain allocated', async () => {
  const ctx = await context();
  const request = buildPlanRequest(ctx);
  expect(request.system).toMatch(/union of.*slot.requiredCoverage/i);
  expect(request.system).toMatch(/verbatim.*blueprint.learningGoal/i);
});

it('activity request distinguishes coverage IDs, transfer assessment and renderable mathematical exposition', async () => {
  const request = buildActivityRequest(await context());
  expect(request.system).toContain('coveredGoals must copy slot.requiredCoverage verbatim');
  expect(request.system).toContain('different numeric inputs');
  expect(request.system).toContain('For explanation or causal reasoning use single-choice');
  expect(request.system).toContain('one mathematical expression per formula block');
  expect(request.system).toContain('parameter table');
});

it('activity request supplies a current-slot ID namespace and Chinese enforceable teaching requirements', async () => {
  const ctx = await context();
  const request = buildActivityRequest(ctx);
  const input = JSON.parse(request.user);
  expect(input.outputRequirements.idPrefix).toBe(ctx.slot.slotId+'-');
  expect(input.outputRequirements.rules.join('\n')).toContain('不得使用已完整解答示例的同一组数值');
  expect(input.outputRequirements.rules.join('\n')).toContain('百分比转小数');
  expect(input.outputRequirements.rules.join('\n')).toContain('必做解释题使用single-choice');
});

it('numerical transfer questions state one reproducible input convention and formulas explain exponent operations', async () => {
  const requirements=JSON.parse(buildActivityRequest(await context()).user).outputRequirements.rules.join('\n');
  expect(requirements).toContain('只输入数字，不写单位或千分位');
  expect(requirements).toContain('指数表示连续乘');
  expect(requirements).toContain('不要把指数当乘以期数');
});

it('financial comparisons state common risk and positive-rate assumptions instead of universal claims', async () => {
  const requirements=JSON.parse(buildActivityRequest(await context()).user).outputRequirements.rules.join('\n');
  expect(requirements).toContain('同风险且可兑现');
  expect(requirements).toContain('给定正利率');
});

it('short-answer protocol reiterates explicit false AI grading and valid JSON field closure', async () => {
  const requirements=JSON.parse(buildActivityRequest(await context()).user).outputRequirements.rules.join('\n');
  expect(requirements).toContain('每个short-answer都必须显式带aiEnhanceFeedback:false');
  expect(requirements).toContain('数组用方括号');
});

it('numeric answer format examples cannot disclose accepted answers while stated parameters remain legal', async () => {
  const ctx=await context();ctx.learningDesign.assessment.formats=['short-answer'];
  const payload=activity(ctx);
  const q={id:'q-format',type:'short-answer' as const,prompt:'一年后收到220元，年利率10%，PV是多少？只输入数字，不写单位，保留两位小数（例如200.00）。',accepted:{normalize:'trim' as const,values:['200','200.00']},aiEnhanceFeedback:false,feedback:{correct:'Discount',incorrect:'Use factor'},knowledgePointIds:[],reviewable:true};
  payload.questions=[q];payload.activity.questionBindings=[{bindingId:'b-format',questionId:q.id,placement:'activity-end',required:true,order:0}];payload.activity.completionRule={type:'required-questions-correct'};
  expect(await validateActivity(ctx,payload)).toMatchObject({ok:false,errorCode:'QUALITY_GATE_FAILED',issues:expect.arrayContaining(['numeric format example reveals accepted answer'])});
  q.prompt='一年后收到220元，年利率10%，PV是多少？只输入数字，不写单位，保留两位小数。';
  expect((await validateActivity(ctx,payload)).ok).toBe(true);
  q.prompt='例如，投资200元一年，年利率10%，想要在一年后收到220元，所需PV是多少？只输入数字。';
  expect((await validateActivity(ctx,payload)).ok).toBe(true);
});

it('fixed monetary scalar numeric aliases must represent one value, without banning multivalued questions', async () => {
  const ctx=await context();ctx.learningDesign.assessment.formats=['short-answer'];const payload=activity(ctx);
  const q={id:'q-scalar',type:'short-answer' as const,prompt:'投资200元，年利率8%，两年后的未来值是多少？只输入数字，保留两位小数。',accepted:{normalize:'trim' as const,values:['233.28','233.3','233.30']},aiEnhanceFeedback:false,feedback:{correct:'Use compound',incorrect:'Check calculation'},knowledgePointIds:[],reviewable:true};
  payload.questions=[q];payload.activity.questionBindings=[{bindingId:'b-scalar',questionId:q.id,placement:'activity-end',required:true,order:0}];payload.activity.completionRule={type:'required-questions-correct'};
  expect(await validateActivity(ctx,payload)).toMatchObject({ok:false,issues:expect.arrayContaining(['monetary scalar answer aliases disagree'])});
  q.accepted.values=['233.28','233.280'];expect((await validateActivity(ctx,payload)).ok).toBe(true);
  q.prompt='两个投资方案未来值分别为233.28元与250.00元，请任选其中一个未来值作答，保留两位小数。';q.accepted.values=['233.28','250.00'];expect((await validateActivity(ctx,payload)).ok).toBe(true);
});
it('latest derived evidence brief preserves actual wrong choice meaning and later correction without guessed diagnoses', async () => {
  const ctx=await context();
  const common={sessionId:'sess-'+ '3'.repeat(16),runId:ctx.runId,activitySnapshotId:'act-snap-'+ '2'.repeat(16),activityId:'prior',questionId:'q-prior',bindingId:'bind-prior',judgedBy:'rule' as const,submittedAt:'2026-10-08T00:00:00.000Z',question:{id:'q-prior',type:'single-choice',prompt:'折现计算方向？',knowledgePointIds:[],reviewable:true,choices:[{id:'wrong',text:'把未来值乘以1+r得到现值'},{id:'correct',text:'把未来值除以1+r得到现值'}]}};
  ctx.evidence=[{...common,evidenceId:'evidence-'+ '4'.repeat(16),attemptId:'att-'+ '4'.repeat(16),answer:'wrong',result:'incorrect',feedback:'Check direction'},{...common,evidenceId:'evidence-'+ '5'.repeat(16),attemptId:'att-'+ '5'.repeat(16),answer:'correct',result:'correct',feedback:'Correct'}];ctx.evidenceState='known';
  const input=JSON.parse(buildActivityRequest(ctx).user);
  expect(input.finalEvidenceBrief.requiresRepair).toBe(true);
  expect(input.finalEvidenceBrief.questions[0]).toMatchObject({questionPrompt:'折现计算方向？',correctedAfterError:true,attempts:[{rawAnswer:'wrong',answerText:'把未来值乘以1+r得到现值',result:'incorrect'},{rawAnswer:'correct',answerText:'把未来值除以1+r得到现值',result:'correct'}]});
  expect(input.evidence.map((e:{answer:string})=>e.answer)).toEqual(['wrong','correct']);
  expect(input.finalEvidenceBrief.instruction).toContain('不要推测未记录的原因');
});
it('frozen slot identity and section headings are explicit output constants, and experiments are distinct from checkpoints', async () => {
  const ctx=await context();const requirements=JSON.parse(buildActivityRequest(ctx).user).outputRequirements;
  expect(requirements.fixedEnvelope).toEqual({activityId:ctx.slot.slotId,coveredGoals:ctx.slot.requiredCoverage,requiredSectionHeadings:ctx.slot.requiredSections});
  expect(requirements.rules.join('\n')).toContain('不能以迁移检查题替代参数变化观察实验');
});
it('plan allocation considers in-scope progression evidence without expanding the current blueprint', async () => {
  const request=buildPlanRequest(await context());
  expect(request.system).toContain('relevant contract progression purposes and expectedEvidence within the current blueprint scope');
  expect(request.system).toContain('Do not allocate contract stages outside that blueprint');
});
it('teaching arithmetic and causal choice claims are checked without leaking derivations in options', async () => {
  const requirements=JSON.parse(buildActivityRequest(await context()).user).outputRequirements.rules.join('\n');
  expect(requirements).toContain('逐项复算每个等号');
  expect(requirements).toContain('每个方向都将公式中的符号完整替换为示例数值');
  expect(requirements).toContain('本金只能加一次');
  expect(requirements).toContain('分解项的总和必须等于差额');
  expect(requirements).toContain('唯一真命题');
  expect(requirements).toContain('选项不附完整推导');
});


it('configured activity returns editor content after two independently captured responses', async () => {
  const ctx = await context();
  ctx.slot.goal = '将过程延长到指定期限，逐步展示变化并观察结果';
  ctx.learningDesign.progression = [{ stage: '当前步骤', purpose: '在指定参数下展开每一步', expectedEvidence: ['独立用新情境计算指定输出量并解释机制'] }];
  const draft = activity(ctx); draft.teachingSummary = 'draft summary';
  const final = activity(ctx); final.teachingSummary = 'editor corrected summary';
  const events: string[] = []; const requests: Array<{system:string;user:string}> = []; const captures: Array<{raw:string;metadata:unknown}> = [];
  const provider = new AIAdaptiveGenerator({complete: async request => {
    requests.push(request); events.push('request-' + requests.length);
    return JSON.stringify(requests.length === 1 ? draft : final);
  }}, async (raw, metadata) => { events.push('capture-' + (captures.length + 1)); captures.push({raw,metadata}); });
  expect(await provider.generateActivity(ctx)).toEqual(final);
  expect(events).toEqual(['request-1','capture-1','request-2','capture-2']);
  const {createHash} = await import('node:crypto');
  expect(captures.map(c=>c.metadata)).toEqual(requests.map((request,index)=>({phase:index===0?'draft':'final',requestHash:createHash('sha256').update(JSON.stringify(request)).digest('hex'),pipelineVersion:'adaptive-ai-editor-v1'})));
  expect(requests[0]).not.toHaveProperty("providerThinking");
  expect(requests[1]).toHaveProperty("providerThinking",true);
  const {providerThinking: _thinking, ...editorWithoutFlag}=requests[1] as typeof requests[1] & {providerThinking?:boolean};
  expect((captures[1]!.metadata as {requestHash:string}).requestHash).not.toBe(createHash("sha256").update(JSON.stringify(editorWithoutFlag)).digest("hex"));
  const editor = JSON.parse(requests[1]!.user);
  expect(editor.draft).toEqual(draft);
  expect(editor.originalRequest).toEqual(requests[0]);
  expect(JSON.parse(requests[0]!.user).slot.goal).toBe('将过程延长到指定期限，逐步展示变化并观察结果');
  expect(editor.context.slot.goal).toBe('将过程延长到指定期限，逐步展示变化并观察结果');
  expect(JSON.parse(requests[0]!.user).learningDesign.progression[0].expectedEvidence).toEqual(['独立用新情境计算指定输出量并解释机制']);
  expect(editor.context.learningDesign.progression[0].expectedEvidence).toEqual(['独立用新情境计算指定输出量并解释机制']);
  expect(editor.context.learningDesign.progression).toEqual([{ stage: '当前步骤', purpose: '在指定参数下展开每一步', expectedEvidence: ['独立用新情境计算指定输出量并解释机制'] }]);
  expect(editor.context).toMatchObject({runId:ctx.runId,slot:ctx.slot,history:ctx.history,evidence:ctx.evidence,remainingLoadBudget:ctx.remainingLoadBudget});
});
it('plan remains exactly one captured request without editor', async () => {
  const ctx=await context(); const plan={slots:ctx.plan.slots,requiredCoverage:ctx.plan.requiredCoverage};
  let calls=0;const captures:unknown[]=[];
  const provider=new AIAdaptiveGenerator({complete:async request=>{expect(request).not.toHaveProperty("providerThinking");calls++;return JSON.stringify(plan)}},async(raw,metadata)=>{captures.push({raw,metadata})});
  expect(await provider.plan(ctx)).toEqual(plan);expect(calls).toBe(1);expect(captures).toEqual([{raw:JSON.stringify(plan),metadata:undefined}]);
});
it('editor reuses initial frozen request when caller changes during draft generation', async()=>{
  const ctx=await context();
  ctx.evidence=[{evidenceId:'evidence-'+ '4'.repeat(16),sessionId:'sess-'+ '3'.repeat(16),runId:ctx.runId,activitySnapshotId:'act-snap-'+ '2'.repeat(16),activityId:'prior',questionId:'prior-q',bindingId:'prior-binding',attemptId:'att-'+ '4'.repeat(16),answer:'wrong',result:'incorrect',judgedBy:'rule',feedback:'actual feedback',submittedAt:'2026-10-08T00:00:00.000Z',question:{id:'prior-q',type:'single-choice',prompt:'actual prompt',choices:[{id:'wrong',text:'actual misconception'}],knowledgePointIds:[],reviewable:true}}];ctx.evidenceState='known';
  const original=structuredClone(ctx);const requests:Array<{system:string;user:string}>=[];
  const draft=activity(ctx);
  const provider=new AIAdaptiveGenerator({complete:async request=>{requests.push(request);if(requests.length===1){ctx.slot.goal='mutated goal';ctx.slot.requiredCoverage.push('mutated');ctx.evidence[0]!.answer='changed-answer';ctx.evidence[0]!.question!.prompt='changed prompt';ctx.history.push({source:{kind:'activity-snapshot',runId:ctx.runId,activitySnapshotId:'act-snap-'+ '2'.repeat(16)},summary:'mutated history',coveredGoals:[]});}return JSON.stringify(draft)}},async()=>{});
  await provider.generateActivity(ctx);
  expect(requests).toHaveLength(2);const editor=JSON.parse(requests[1]!.user);
  expect(editor.context.slot).toEqual(original.slot);expect(editor.context.history).toEqual([]);expect(editor.context.evidence).toEqual(original.evidence);
  expect(editor.originalRequest).toEqual(requests[0]);expect(editor.context).not.toHaveProperty('unrelatedNotes');
});
it.each(['draft-network','draft-json','draft-capture','editor-network','editor-json','editor-capture'] as const)('activity %s failure never falls back or sends a third request',async failure=>{
  const ctx=await context();let calls=0;const captures:Array<{raw:string;phase:unknown}>=[];
  const provider=new AIAdaptiveGenerator({complete:async()=>{calls++;if(failure===(calls===1?'draft-network':'editor-network'))throw new Error(failure);if(failure===(calls===1?'draft-json':'editor-json'))return '{broken';return JSON.stringify(activity(ctx))}},async(raw,metadata)=>{captures.push({raw,phase:metadata?.phase});if(failure===(metadata?.phase==='draft'?'draft-capture':'editor-capture'))throw new Error(failure)});
  await expect(provider.generateActivity(ctx)).rejects.toThrow();
  const expectedCalls=failure.startsWith('draft')?1:2;expect(calls).toBe(expectedCalls);
  if(!failure.endsWith('network'))expect(captures.at(-1)?.phase).toBe(failure.startsWith('draft')?'draft':'final');
});
it('concurrent per-job generator copies capture draft and final into their own sinks',async()=>{
  const a=await context(),b=await context();b.slot={...b.slot,slotId:'b0'};
  const provider=new AIAdaptiveGenerator({complete:async request=>{const input=JSON.parse(request.user);return JSON.stringify(activity((input.context??input) as ActivityContext))}});
  const left:unknown[]=[],right:unknown[]=[];
  const result=await Promise.all([provider.withCaptureRaw(async(raw,metadata)=>{left.push({id:JSON.parse(raw).activity.id,phase:metadata?.phase})}).generateActivity(a),provider.withCaptureRaw(async(raw,metadata)=>{right.push({id:JSON.parse(raw).activity.id,phase:metadata?.phase})}).generateActivity(b)]);
  expect(result.map(r=>r.activity.id)).toEqual(['a0','b0']);expect(left).toEqual([{id:'a0',phase:'draft'},{id:'a0',phase:'final'}]);expect(right).toEqual([{id:'b0',phase:'draft'},{id:'b0',phase:'final'}]);
});
it('final edited wrong identity and coverage remain rejected by the existing quality gate',async()=>{
  const ctx=await context();const draft=activity(ctx),final=activity(ctx);final.activity.id='wrong-slot';final.coveredGoals=['unallocated'];let calls=0;
  const provider=new AIAdaptiveGenerator({complete:async()=>JSON.stringify(++calls===1?draft:final)},async()=>{});
  const output=await provider.generateActivity(ctx);expect(output).toEqual(final);expect((await validateActivity(ctx,output)).ok).toBe(false);expect(calls).toBe(2);
});

it.each(['draft','final'] as const)('%s raw saving precedes strict JSON parsing even when both would fail',async phase=>{
  const ctx=await context();let calls=0;const captured:string[]=[];
  const provider=new AIAdaptiveGenerator({complete:async()=>{calls++;return phase==='draft'||calls===2?'{malformed':JSON.stringify(activity(ctx))}},async(raw,metadata)=>{captured.push(raw);if(metadata?.phase===phase)throw new Error('capture precedence')});
  await expect(provider.generateActivity(ctx)).rejects.toThrow('capture precedence');expect(calls).toBe(phase==='draft'?1:2);expect(captured.at(-1)).toBe('{malformed');
});


it('plan request preserves literal contract allocation candidates without preselecting outside-scope stages',async()=>{
  const ctx=await context();ctx.blueprint.scope='Only the current process; later topic excluded';
  ctx.learningDesign.progression=[{stage:'Current process',purpose:'  展开指定期数；按完整过程观察。',expectedEvidence:['用独立新案例计算指定量','解释变化机制']},{stage:'Later topic',purpose:'尚未纳入的后续目标',expectedEvidence:['另一范围的能力']}];
  const input=JSON.parse(buildPlanRequest(ctx).user);
  expect(input.coverageAllocationCandidates).toEqual([{stage:'Current process',purpose:'  展开指定期数；按完整过程观察。',expectedEvidence:['用独立新案例计算指定量','解释变化机制']},{stage:'Later topic',purpose:'尚未纳入的后续目标',expectedEvidence:['另一范围的能力']}]);
  expect(input.blueprint.scope).toBe('Only the current process; later topic excluded');
  expect(input).not.toHaveProperty('slots');expect(input).not.toHaveProperty('requiredCoverage');
});


it('thinking-enabled editor still saves literal thought-prefixed content and rejects it without fallback',async()=>{
  const ctx=await context();let calls=0;const captures:Array<{raw:string;phase:unknown}>=[];
  const finalRaw='<think>provider thought text</think>'+JSON.stringify(activity(ctx));
  const provider=new AIAdaptiveGenerator({complete:async request=>{calls++;if(calls===2)expect(request).toHaveProperty('providerThinking',true);return calls===1?JSON.stringify(activity(ctx)):finalRaw;}},async(raw,metadata)=>{captures.push({raw,phase:metadata?.phase})});
  await expect(provider.generateActivity(ctx)).rejects.toThrow();
  expect(calls).toBe(2);expect(captures[1]).toEqual({raw:finalRaw,phase:'final'});
});
