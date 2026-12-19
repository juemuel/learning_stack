import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AIGatewayError } from '../../src/modules/ai/ai-gateway.js';
import { safeAdaptiveFailure } from '../../src/modules/adaptive/adaptive-failure-diagnostics.js';
import { AdaptiveGenerationService } from '../../src/modules/adaptive/adaptive-generation-service.js';
import { harness, waitFor } from './adaptive-fixtures.js';

it('preserves only safe failure fields, never provider messages or credentials', () => {
  const cause = Object.assign(new Error('AI 请求超时（30000ms）'), { code: 'ETIMEDOUT', secret: 'Bearer secret' });
  expect(safeAdaptiveFailure(new AIGatewayError('REQUEST_FAILED', 'secret https://credential', cause), 123)).toEqual({ reason: 'REQUEST_FAILED', elapsedMs: 123, networkCode: 'ETIMEDOUT', timeoutMs: 30000 });
  expect(safeAdaptiveFailure(new AIGatewayError('REQUEST_FAILED', 'AI 服务返回 HTTP 503'), 2)).toEqual({ reason: 'REQUEST_FAILED', elapsedMs: 2, httpStatus: 503 });
  const unsafe = safeAdaptiveFailure(new AIGatewayError('REQUEST_FAILED', 'secret HTTP 503 token', { code: 'secret', message: 'secret timeout 999' }), 5);
  expect(unsafe).toEqual({ reason: 'REQUEST_FAILED', elapsedMs: 5 });
  expect(JSON.stringify(unsafe)).not.toContain('secret');
  expect(safeAdaptiveFailure(new Error('Bearer secret'), 5)).toEqual({ reason: 'GENERATION_FAILED', elapsedMs: 5 });
  expect(safeAdaptiveFailure(Object.assign(new AIGatewayError('REQUEST_FAILED', 'secret'), { reason: 'Bearer secret' }), 6)).toEqual({ reason: 'GENERATION_FAILED', elapsedMs: 6 });
});

it('stores attempt failure diagnostics immutably and without arbitrary fields', async () => {
  const h = await harness();
  const jobId = 'adapt-job-' + '8'.repeat(16);
  await h.store.captureFailure(jobId, 1, new AIGatewayError('REQUEST_FAILED', 'AI 服务返回 HTTP 429'), 12);
  const path = join(h.root, 'adaptive-diagnostics', jobId, '1.failure.json');
  const original = await readFile(path, 'utf8');
  expect(JSON.parse(original)).toEqual({ jobId, attemptNo: 1, reason: 'REQUEST_FAILED', elapsedMs: 12, httpStatus: 429 });
  await expect(h.store.captureFailure(jobId, 1, new Error('secret'), 99)).rejects.toThrow();
  expect(await readFile(path, 'utf8')).toBe(original);
});

it('still marks generation failed when diagnostic persistence fails', async () => {
  const h = await harness();
  let captures = 0;
  h.store.captureFailure = async () => { captures++; throw new Error('disk failure'); };
  const service = new AdaptiveGenerationService({ ...h, generator: { plan: async () => { throw new AIGatewayError('REQUEST_FAILED', 'secret'); }, generateActivity: async () => { throw new Error('unused'); } }, strategyName: 'test' });
  await service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await service.statusForRun(h.run.runId)).status === 'failed');
  expect(captures).toBe(1);
  expect(await service.statusForRun(h.run.runId)).toMatchObject({ status: 'failed', errorCode: 'AI_UNAVAILABLE' });
});
