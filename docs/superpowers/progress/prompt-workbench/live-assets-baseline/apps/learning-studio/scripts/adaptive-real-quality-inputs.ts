import type { AIGatewayRequest } from "../src/modules/ai/ai-gateway.js";
import type { ActivityContext, PlanContext } from "../src/modules/adaptive/adaptive-generator.js";
import { PLAN_SYSTEM_PROMPT, ACTIVITY_SYSTEM_PROMPT, ACTIVITY_EDITOR_SYSTEM_PROMPT } from "../src/modules/adaptive/ai-adaptive-generator.js";
import type { Question } from '../src/shared/version-contracts.js';
/** Synthetic driver answers are experiment inputs, never learner mastery evidence. */
export function simulatedAnswers(question: Question): { correct: string; wrong: string; reasoning: string } {
  if (question.type === 'single-choice') {
    const distractors=question.choices.filter(c=>c.id!==question.correctChoiceId);
    const selected=distractors.find(c=>/乘以|直接比较|利率.*(高|增加)|不.*折现/.test(c.text))??distractors[0];
    if(!selected)throw new Error('No legal synthetic distractor');
    return {correct:question.correctChoiceId,wrong:selected.id,reasoning:selected.text};
  }
  if (question.type === 'short-answer') {
    const numericAnswer=question.accepted.values[0]?.replace(/[元\s,，]/g,'');
    const nominal=question.prompt.match(/([0-9][0-9,，]*(?:\.[0-9]+)?)\s*元/);
    if(!numericAnswer||!/^\d+(?:\.\d+)?$/.test(numericAnswer)||!nominal)throw new Error('Simulation requires objective numeric question with a stated cash amount');
    const wrong=String(Number(nominal[1]!.replace(/[,，]/g,'')));
    if(question.accepted.values.some(value=>Number(value.replace(/[元\s,，]/g,''))===Number(wrong)))throw new Error('Cannot derive a genuine nominal-amount error');
    return {correct:question.accepted.values[0]!,wrong,reasoning:'将题目名义现金金额直接当作换算后的金额，忽略计息或折现'};
  }
  throw new Error('Unsupported simulated question');
}

export async function prepareQualityOutput(directory: string): Promise<void> {
  const { mkdir, readdir } = await import('node:fs/promises');
  await mkdir(directory,{recursive:true});
  if((await readdir(directory)).length)throw new Error('Experiment requires a fresh output directory; existing artifacts are preserved');
}

/** Persist the actual HTTP outcome before rejecting a mislabeled synthetic evidence branch. */
export async function recordAndAssertSimulatedJudgment(record: () => Promise<void>, judgment: unknown, expected: 'correct' | 'incorrect'): Promise<void> {
  await record();
  const observed=judgment&&typeof judgment==='object'?(judgment as {result?:unknown}).result:undefined;
  if(observed!==expected)throw new Error(`Expected ${expected} actual judgment; observed ${String(observed)}. This evidence branch is invalid.`);
}

/** Experiment-only classification by exported prompt identity; production passes phase metadata explicitly. */
export function qualityRequestContext(request: AIGatewayRequest): {phase:'plan'|'draft'|'editor';context:PlanContext|ActivityContext} {
  const input=JSON.parse(request.user);
  if(request.system===PLAN_SYSTEM_PROMPT)return {phase:'plan',context:input as PlanContext};
  if(request.system===ACTIVITY_SYSTEM_PROMPT)return {phase:'draft',context:input as ActivityContext};
  if(request.system===ACTIVITY_EDITOR_SYSTEM_PROMPT){
    if(!input.context||!input.context.slot||typeof input.context.runId!=='string'||!Array.isArray(input.context.history))throw new Error('Editor request missing frozen activity context');
    return {phase:'editor',context:input.context as ActivityContext};
  }
  throw new Error('Unknown adaptive sampling request phase');
}
export async function assertQualityRequestAllowed(request:AIGatewayRequest, gates:ReadonlyMap<string,{ready:Promise<boolean>}>):Promise<ReturnType<typeof qualityRequestContext>> {
  const classified=qualityRequestContext(request);
  if(classified.phase!=='plan'){
    const context=classified.context as ActivityContext;
    if(context.slot.order>0 && await gates.get(context.runId)?.ready!==true)throw new Error('Synthetic evidence validation failed; no next-activity network call sent');
  }
  return classified;
}
export function qualityGenerationWaitBudget(timeoutMs:number,count:number):number {
  return (count===1?3:2)*timeoutMs+30000;
}

/** Diagnostic parsing shares production whole-response rules, without changing network received status. */
export { parseAdaptiveJson as parseQualityResponse } from "../src/modules/adaptive/ai-adaptive-generator.js";
