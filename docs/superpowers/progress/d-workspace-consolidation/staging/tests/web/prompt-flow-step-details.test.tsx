// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { FlowStepDetail, StepStatus } from '../../src/shared/prompt-flow-contracts.js';
import { PromptFlowStepDetails } from '../../src/web/components/PromptFlowStepDetails.js';
import { client, detail } from './flow-test-fixtures.js';
afterEach(cleanup);
function checkpoint(kind: 'running-input' | 'delayed-ai' | 'gateway-failed' | 'decode-failed' | 'recovered-interrupted'): FlowStepDetail {
  const d = detail('flow-checkpoint', kind === 'decode-failed' ? 1 : 0);
  const committed = kind !== 'running-input' && kind !== 'decode-failed';
  const failed = kind === 'gateway-failed' || kind === 'decode-failed';
  const status: StepStatus = failed ? 'failed' : 'running';
  const requestHash = committed ? 'committed-request-hash' : null;
  const responseHash = kind === 'recovered-interrupted' ? 'recovered-raw-hash' : null;
  const callStarted = committed ? '2026-10-09T00:00:01Z' : null;
  const raw = kind === 'recovered-interrupted' ? ' original partial raw ' : null;
  return { ...d, record: { ...d.record, status, artifactAvailable: false, inputHash: 'persisted-input-hash', outputHash: null, requestHash, responseHash, callStarted, reason: failed ? 'producer failure' : null, issues: failed ? ['producer failure'] : [] }, input: kind === 'decode-failed' ? { raw: 'invalid complete JSON' } : { userBrief: 'persisted real input', references: [] }, output: null, inputHash: 'persisted-input-hash', outputHash: null, requestHash, responseHash, callStarted, raw, request: committed ? { system: 'frozen compiled system', user: 'frozen compiled user' } : null };
}
it.each(['running-input', 'delayed-ai', 'gateway-failed', 'decode-failed', 'recovered-interrupted'] as const)('W1: %s detail is inspectable before completed-output artifactAvailable', async kind => {
  const c = client(), d = checkpoint(kind); c.step = vi.fn(async () => d);
  render(<PromptFlowStepDetails client={c} flowId={d.flowId} step={d.record}/>);
  expect(await screen.findByText('persisted-input-hash')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '重新读取步骤（GET）' })).toBeInTheDocument();
  if (d.request) expect(screen.getByText(/frozen compiled system/)).toBeInTheDocument();
  if (d.raw !== null) expect(screen.getByText(/original partial raw/)).toBeInTheDocument();
  if (kind === 'decode-failed') expect(within(screen.getByRole('region',{name:'本次实际输入'})).getByText('invalid complete JSON')).toBeInTheDocument();
  expect(c.start).not.toHaveBeenCalled(); expect(c.preview).not.toHaveBeenCalled(); expect(c.processingPreview).not.toHaveBeenCalled();
});
it('W1: selected running input checkpoint refreshes when request/call/raw are committed and status fails', async () => {
  const c = client(), input = checkpoint('running-input'), requested = checkpoint('delayed-ai'), raw = checkpoint('recovered-interrupted'), failed = { ...raw, record: { ...raw.record, status: 'failed' as const, reason: 'interrupted transport' } };
  c.step = vi.fn().mockResolvedValueOnce(input).mockResolvedValueOnce(requested).mockResolvedValueOnce(raw).mockResolvedValueOnce(failed);
  const v = render(<PromptFlowStepDetails client={c} flowId={input.flowId} step={input.record}/>);
  await screen.findByText('persisted-input-hash');
  v.rerender(<PromptFlowStepDetails client={c} flowId={input.flowId} step={requested.record}/>); await screen.findByText(/frozen compiled system/);
  v.rerender(<PromptFlowStepDetails client={c} flowId={input.flowId} step={raw.record}/>); await screen.findByText(/original partial raw/);
  v.rerender(<PromptFlowStepDetails client={c} flowId={input.flowId} step={failed.record}/>); await waitFor(() => expect(c.step).toHaveBeenCalledTimes(4));
  expect(c.start).not.toHaveBeenCalled();
});
it.each(['pending', 'seeded', 'skipped'] as const)('W1: intentionally absent %s retains reason and never requests an executed detail', async status => {
  const c = client(), d = checkpoint('running-input'); const record = { ...d.record, status, inputHash: null, startedAt: null, reason: 'actual absence reason' };
  render(<PromptFlowStepDetails client={c} flowId={d.flowId} step={record}/>);
  expect(screen.getByText('actual absence reason')).toBeInTheDocument(); expect(c.step).not.toHaveBeenCalled(); expect(screen.queryByRole('button', { name: '重新读取步骤（GET）' })).not.toBeInTheDocument();
});
it('W1: executed detail read errors remain actionable with explicit GET retry', async () => {
  const c = client(), d = checkpoint('gateway-failed'); c.step = vi.fn().mockRejectedValueOnce(new Error('required artifact checksum mismatch')).mockResolvedValueOnce(d);
  render(<PromptFlowStepDetails client={c} flowId={d.flowId} step={d.record}/>); await screen.findByText('required artifact checksum mismatch');
  fireEvent.click(screen.getByRole('button', { name: '重新读取步骤（GET）' })); await screen.findByText('persisted-input-hash'); expect(c.start).not.toHaveBeenCalled();
});
it('W2: actual nested draft diagnostics warn about repair rather than final approval', async () => {
  const c = client(), base = detail('flow-diagnostics', 16);
  const d = { ...base, input: { context: {}, draft: { activity: { id: 'repairable' } } }, output: { draft: { activity: { id: 'repairable' } }, diagnostics: { scope: 'local-structure-only', semantic: 'not-run', publishedSnapshotsChecked: 0, ok: false, errorCode: 'SCHEMA_FAILED', issues: ['missing completionRule'] }, warning: '发现问题，交编辑器修复；教材尚未合格' }, gate: { ok: false, errorCode: 'SCHEMA_FAILED', issues: ['missing completionRule'] } };
  c.step = vi.fn(async () => d); const v = render(<PromptFlowStepDetails client={c} flowId={d.flowId} step={d.record}/>);
  await waitFor(() => expect(v.container.querySelector('.flow-warning')).toHaveTextContent('发现问题，交编辑器修复；教材尚未合格')); expect(v.container.querySelector('.flow-warning')).toHaveTextContent('检查执行完成不代表教材合格');
});
it('W2: final gate failure never claims it is being sent to the editor', async () => {
  const c = client(), base = detail('flow-final', 24); c.step = vi.fn(async () => ({ ...base, output: { activity: { id: 'invalid-final' } }, gate: { ok: false, errorCode: 'SCHEMA_FAILED', issues: ['still missing completionRule'] } }));
  const v = render(<PromptFlowStepDetails client={c} flowId={base.flowId} step={base.record}/>);
  await waitFor(() => expect(v.container.querySelector('.flow-warning')).toHaveTextContent('质量门未通过')); expect(v.container.querySelector('.flow-warning')).not.toHaveTextContent('交编辑器修复');
});
