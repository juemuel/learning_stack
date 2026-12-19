
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { afterEach, expect, it, vi } from 'vitest';
import { createAdaptiveGeneratorFromEnv } from '../../src/modules/adaptive/ai-adaptive-generator.js';
import { HttpAIGateway, aiGatewayConfigFromEnv } from '../../src/modules/ai/ai-gateway.js';
import { FakeAdaptiveGenerator, type ActivityContext } from '../../src/modules/adaptive/adaptive-generator.js';
import { harness, activity } from './adaptive-fixtures.js';

const configured = { LEARNING_STUDIO_AI_BASE_URL:'http://8.8.8.8/v1', LEARNING_STUDIO_AI_MODEL:'offline-test' };
afterEach(() => vi.restoreAllMocks());

// Replace only the external HTTP boundary. Real factory, gateway, endpoint checks and nodePostJson run offline.
function offlineHttp(content: () => unknown) {
  const budgets: number[] = [];
  const socketBudgets: number[] = [];
  const bodies: unknown[] = [];
  const transport = vi.spyOn(http, 'request').mockImplementation(((options: http.RequestOptions, callback: (response: http.IncomingMessage) => void) => {
    budgets.push(options.timeout as number);
    const request = Object.assign(new EventEmitter(), {
      setTimeout: (timeout: number) => { socketBudgets.push(timeout); return request; },
      destroy: (error: Error) => { request.emit('error', error); return request; },
      end: (body: string) => { bodies.push(JSON.parse(body)); queueMicrotask(() => {
        const response = Object.assign(new EventEmitter(), { statusCode:200 });
        callback(response as unknown as http.IncomingMessage);
        response.emit('data', Buffer.from(JSON.stringify({choices:[{message:{content:JSON.stringify(content())}}]})));
        response.emit('end');
      }); }
    });
    return request as unknown as http.ClientRequest;
  }) as typeof http.request);
  return { budgets, socketBudgets, bodies, transport };
}

async function context(): Promise<ActivityContext> {
  const h=await harness(); const plan=await new FakeAdaptiveGenerator().plan(h.context); const slot=plan.slots[0]!;
  return {...h.context,runId:h.run.runId,slot,plan:{...plan,planId:'plan-'+ '1'.repeat(16),identity:h.context.identity,inputHash:'1'.repeat(64),generatedAt:'2026-10-08T00:00:00.000Z'},history:[],evidence:[],evidenceState:'unknown',remainingLoadBudget:{}};
}

it.each([undefined,'','  '] as const)('adaptive factory uses 360-second inactivity budget for all phases when timeout is %s',async timeout=>{
  const ctx=await context(); const wire=offlineHttp(()=>wire.budgets.length===1?{slots:ctx.plan.slots,requiredCoverage:ctx.plan.requiredCoverage}:activity(ctx));
  const provider=createAdaptiveGeneratorFromEnv({...configured,LEARNING_STUDIO_AI_TIMEOUT_MS:timeout})!.withCaptureRaw!(async()=>{});
  await provider.plan(ctx);await provider.generateActivity(ctx);
  expect(wire.budgets).toEqual([360000,360000,360000]);expect(wire.socketBudgets).toEqual([360000,360000,360000]);
});
it.each([['45000',45000],['0',30000],['invalid',30000]] as const)('adaptive factory preserves explicit existing timeout semantics for %s',async(value,budget)=>{
  const ctx=await context();const wire=offlineHttp(()=>({slots:ctx.plan.slots,requiredCoverage:ctx.plan.requiredCoverage}));
  const provider=createAdaptiveGeneratorFromEnv({...configured,LEARNING_STUDIO_AI_TIMEOUT_MS:value})!.withCaptureRaw!(async()=>{});
  await provider.plan(ctx);expect(wire.budgets).toEqual([budget]);expect(wire.socketBudgets).toEqual([budget]);
});
it('common gateway retains its actual 30-second inactivity timeout',async()=>{
  const wire=offlineHttp(()=>({common:true}));const config=aiGatewayConfigFromEnv(configured)!;
  expect(await new HttpAIGateway(config).complete({system:'offline',user:'{}'})).toBe('{"common":true}');
  expect(wire.budgets).toEqual([30000]);expect(wire.socketBudgets).toEqual([30000]);
});
it('missing provider config stays unavailable and explicit fake stays offline',async()=>{
  const wire=offlineHttp(()=>({}));
  expect(createAdaptiveGeneratorFromEnv({})).toBeNull();
  expect(createAdaptiveGeneratorFromEnv({LEARNING_STUDIO_AI_BASE_URL:configured.LEARNING_STUDIO_AI_BASE_URL})).toBeNull();
  expect(createAdaptiveGeneratorFromEnv({...configured,LEARNING_STUDIO_ADAPTIVE_GENERATOR:'fake'})).toBeInstanceOf(FakeAdaptiveGenerator);
  expect(wire.transport).not.toHaveBeenCalled();
});

it('real adaptive factory sends thinking only on editor while retaining one plan and two activity responses',async()=>{
  const ctx=await context();const final=activity(ctx);final.teachingSummary='unique editor response';
  const wire=offlineHttp(()=>wire.budgets.length===1?{slots:ctx.plan.slots,requiredCoverage:ctx.plan.requiredCoverage}:wire.budgets.length===2?activity(ctx):final);
  const captures:Array<{raw:string;phase:unknown}>=[];
  const provider=createAdaptiveGeneratorFromEnv({...configured,LEARNING_STUDIO_AI_AUTH_HEADER:'api-key'})!.withCaptureRaw!(async(raw,metadata)=>{captures.push({raw,phase:metadata?.phase})});
  await provider.plan(ctx);expect(await provider.generateActivity(ctx)).toEqual(final);
  expect(wire.bodies.map(body=>(body as {chat_template_kwargs:{enable_thinking:boolean}}).chat_template_kwargs.enable_thinking)).toEqual([false,false,true]);
  expect(wire.budgets).toEqual([360000,360000,360000]);expect(wire.transport).toHaveBeenCalledTimes(3);
  expect(captures.map(c=>c.phase)).toEqual([undefined,'draft','final']);expect(JSON.parse(captures[2]!.raw)).toEqual(final);
});
