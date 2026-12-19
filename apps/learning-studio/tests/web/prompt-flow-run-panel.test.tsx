// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PromptFlowRunPanel } from '../../src/web/components/PromptFlowRunPanel.js';
import { PromptFlowStepDetails } from '../../src/web/components/PromptFlowStepDetails.js';
import { ApiError } from '../../src/web/api/authoring-client.js';
import { client, detail, preview, promptBundle, run } from './flow-test-fixtures.js';
function mount(c = client(), path = '/author/prompts') { const view = render(<MemoryRouter initialEntries={[path]}><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>); return { c, ...view }; }
async function openOutline() {
  fireEvent.click(await screen.findByRole('button', { name: '课程大纲' }));
  const sidebar = within(screen.getByRole('complementary', { name: '流程步骤侧栏' }));
  fireEvent.click(sidebar.getByText(/内部处理与检查/)); fireEvent.click(sidebar.getByRole('button', { name: /准备大纲输入/ }));
}
async function useExampleFlowInput() {
  const source = await screen.findByLabelText('流程输入来源');
  if ((source as HTMLSelectElement).value === 'simple') fireEvent.change(source, { target: { value: 'example' } });
}
afterEach(() => { cleanup(); vi.useRealTimers(); });
it('cancels the selected running flow without starting another provider call',async()=>{
 const c=client(),running=run('flow-cancel-ui','running');
 c.get=vi.fn(async()=>running);const cancelled={...running,status:'interrupted' as const,activeStepId:null,error:{code:'FLOW_CANCELLED',stepId:null,message:'用户取消执行'}};
 c.cancel=vi.fn(async()=>cancelled);mount(c,'/author/prompts?flowId=flow-cancel-ui');
 fireEvent.click(await screen.findByRole('button',{name:'取消当前流程'}));
 await screen.findByText('流程已取消；保留已执行记录，不自动重试。');
 expect(c.cancel).toHaveBeenCalledWith('flow-cancel-ui');expect(c.start).not.toHaveBeenCalled();
});
it('does not claim cancellation if the flow completed before the cancellation request',async()=>{
 const c=client();c.get=vi.fn(async()=>run('flow-cancel-race','running'));c.cancel=vi.fn(async()=>run('flow-cancel-race','succeeded'));
 mount(c,'/author/prompts?flowId=flow-cancel-race');fireEvent.click(await screen.findByRole('button',{name:'取消当前流程'}));
 await screen.findByText(/流程已结束：/);expect(screen.queryByText('流程已取消；保留已执行记录，不自动重试。')).not.toBeInTheDocument();
});
it('business stage sidebar folds real internal actions and keeps failed partial detail GET accessible', async () => {
  const c = client(), failed = run('flow-business-failed', 'failed'); failed.steps[15]!.status = 'failed'; failed.steps[15]!.artifactAvailable = false; failed.steps[15]!.outputHash = null; failed.error = { code: 'INVALID_JSON', stepId: failed.steps[15]!.stepId, message: 'raw decode failed' }; c.get = vi.fn(async () => failed); const d = detail(failed.flowId, 15); c.step = vi.fn(async () => ({ ...d, record: failed.steps[15]!, input: { raw: '真实失败原文' }, output: null, outputHash: null }));
  mount(c, '/author/prompts?flowId=flow-business-failed'); fireEvent.click(await screen.findByRole('button', { name: '活动起草' }));
  expect(screen.getByRole('heading', { name: '活动起草' })).toBeInTheDocument(); expect(screen.getByText(/内部处理与检查/).closest('details')).not.toHaveAttribute('open');
  await within(await screen.findByRole('region',{name:'本次实际输入'})).findByText('真实失败原文'); expect(c.step).toHaveBeenCalledWith('flow-business-failed', 'flow-business-failed-15', expect.any(AbortSignal)); expect(c.start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/内部处理与检查/)); expect(within(screen.getByRole('complementary', { name: '流程步骤侧栏' })).getByRole('button', { name: /整理初稿响应/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('流程起点').querySelector('option[value="activity-draft"]')).toHaveTextContent('活动起草');
});
it('business internal selection returns close focus to its parent card and retains all safe operation entries', async () => {
  mount(); await openOutline(); fireEvent.click(screen.getByRole('button', { name: '关闭流程步骤详情' })); expect(screen.getByRole('button', { name: '课程大纲' })).toHaveFocus();
  const groups = [{ title: '课程大纲', actions: ['准备大纲输入', '选择目标版本'] }, { title: '活动规划', actions: ['准备规划上下文', '选择当前活动'] }, { title: '活动起草', actions: ['准备活动上下文'] }];
  for (const group of groups) { fireEvent.click(screen.getByRole('button', { name: group.title })); const panel = within(screen.getByRole('complementary', { name: '流程步骤侧栏' })); const summary = panel.getByText(/内部处理与检查/); if (!summary.closest('details')!.open) fireEvent.click(summary); for (const action of group.actions) { fireEvent.click(panel.getByRole('button', { name: new RegExp(action) })); expect(screen.getByRole('button', { name: '预览此处理（0 AI）' })).toBeInTheDocument(); } }
});
it('business compat branch shows three stages and keeps each real internal action', async () => {
  mount(); fireEvent.change(await screen.findByLabelText('流程分支'), { target: { value: 'compat-version' } });
  const graph = within(screen.getByRole('region', { name: '流程执行无限画布' })); expect(graph.getAllByRole('button')).toHaveLength(3); expect(graph.getByRole('button', { name: '版本创作' })).toBeInTheDocument();
  expect(screen.getByLabelText('流程起点').querySelector('option[value="version-content"]')).toHaveTextContent('版本创作');
  fireEvent.click(graph.getByRole('button', { name: '版本创作' })); const panel = within(screen.getByRole('complementary', { name: '流程步骤侧栏' })); fireEvent.click(panel.getByText(/内部处理与检查/)); expect(panel.getByRole('button', { name: /准备规划上下文/ })).toBeInTheDocument(); expect(panel.getByRole('button', { name: /整理并检查版本产物/ })).toBeInTheDocument();
});
it('previews unknown counts and copies the complete validated example into editable custom JSON', async () => { const { c } = mount(); await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button', { name: '预览流程范围（0 AI）' })); await screen.findByText(/最多 6 次/); expect(screen.getByText(/版本总数：待实际/)).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: '复制示例为自定义输入' })); expect(screen.getByLabelText('流程自定义起始 JSON')).toHaveValue(JSON.stringify(preview.startContext, null, 2)); await useExampleFlowInput(); fireEvent.click(screen.getByRole('button', { name: '预览流程范围（0 AI）' })); await waitFor(() => expect(c.preview).toHaveBeenLastCalledWith(expect.objectContaining({ contextSource: 'custom', startContext: preview.startContext }))); expect(c.start).not.toHaveBeenCalled(); });
it('POST becomes submitting immediately, freezes working bundles and blocks a duplicate click', async () => { const c = client(); let resolve!: (value: ReturnType<typeof run>) => void; c.start = vi.fn(() => new Promise<ReturnType<typeof run>>(r => { resolve = r; })); const v = mount(c); const button = await screen.findByRole('button', { name: '运行流程试跑' }); await useExampleFlowInput(); fireEvent.click(button); expect(await screen.findByText('正在提交流程请求')).toBeInTheDocument(); expect(button).toBeDisabled(); fireEvent.click(button); expect(c.start).toHaveBeenCalledTimes(1); expect(vi.mocked(c.start).mock.calls[0]![0].promptBundle.texts.style).toBe('working prompt'); await act(async () => resolve(run())); await screen.findByText('frozen-prompt'); v.unmount(); });
it('unknown POST keeps original key/body across edits and only explicit confirmation resubmits', async () => { const c = client(); c.start = vi.fn().mockRejectedValueOnce(new Error('network unknown')).mockResolvedValueOnce(run()); mount(c); await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button', { name: '运行流程试跑' })); await screen.findByText(/提交结果未确认/); fireEvent.change(screen.getByLabelText('流程起点'), { target: { value: 'activity-editor' } }); expect(c.start).toHaveBeenCalledTimes(1); fireEvent.click(screen.getByRole('button', { name: '确认本次流程提交（同 key 原输入）' })); await screen.findByText('frozen-prompt'); const calls = vi.mocked(c.start).mock.calls; expect(calls[1]![0]).toEqual(calls[0]![0]); });
it('reload flowId only GETs and read failure halts animation until explicit GET refresh', async () => { const c = client(); c.get = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(run('restored', 'running')); const v = mount(c, '/author/prompts?flowId=restored'); await screen.findByText(/流程状态读取中断/); expect(v.container.querySelector('.flow-node-active')).toBeNull(); fireEvent.click(screen.getByRole('button', { name: '重新读取流程状态（GET）' })); await waitFor(() => expect(v.container.querySelector('.flow-node-active')).not.toBeNull()); expect(c.start).not.toHaveBeenCalled(); v.unmount(); });
it('transfer edits use registry paths; preview reflects them; CAS conflict keeps edits', async () => { const c = client(); c.saveDraft = vi.fn(async () => { throw new ApiError(409, 'CONFLICT', '处理中间草稿冲突'); }); mount(c); await openOutline(); fireEvent.change(screen.getByLabelText('userBrief 来源'), { target: { value: '1' } }); fireEvent.click(screen.getByRole('button', { name: '预览此处理（0 AI）' })); await screen.findByText(/actual preview marker/); expect(c.processingPreview).toHaveBeenCalledWith(expect.objectContaining({ transferBundle: expect.objectContaining({ steps: expect.objectContaining({ 'outline-input-transfer': expect.objectContaining({ safeOps: expect.arrayContaining([expect.objectContaining({ source: 'flow.contract', pointer: '/competencyGoal' })]) }) }) }) })); fireEvent.click(screen.getByRole('button', { name: '保存处理草稿' })); await screen.findByText('处理中间草稿冲突'); expect(screen.getByLabelText('userBrief 来源')).toHaveValue('1'); expect(c.activate).not.toHaveBeenCalled(); });
it('invalid custom/history JSON never submits or substitutes an example', async () => { const { c } = mount(); fireEvent.change(await screen.findByLabelText('流程输入来源'), { target: { value: 'custom' } }); fireEvent.change(screen.getByLabelText('流程自定义起始 JSON'), { target: { value: 'invalid' } }); await useExampleFlowInput(); fireEvent.click(screen.getByRole('button', { name: '运行流程试跑' })); await screen.findByText(/有效 JSON/); expect(c.start).not.toHaveBeenCalled(); });
it('obsolete step detail is rejected by both run and step identity', async () => { const c = client(); let resolve!: (value: ReturnType<typeof detail>) => void; c.step = vi.fn().mockImplementationOnce(() => new Promise(r => { resolve = r; })).mockResolvedValueOnce({ ...detail('new', 4), output: { current: 'new detail' } }); const v = render(<PromptFlowStepDetails client={c} flowId="old" step={run('old').steps[3]!}/>); v.rerender(<PromptFlowStepDetails client={c} flowId="new" step={run('new').steps[4]!}/>); await screen.findByText('new detail'); await act(async () => resolve({ ...detail('old'), output: { obsolete: 'late old detail' } })); expect(screen.queryByText(/late old detail/)).not.toBeInTheDocument(); });
it('step details expose the real nested draft diagnostics warning and hashes', async () => { const c = client(), d = detail('flow-1', 16); c.step = vi.fn(async () => ({ ...d, output: { draft: { activity: { id: 'repairable' } }, diagnostics: { ok: false, issues: ['missing completionRule'], scope: 'local-structure-only', semantic: 'not-run', publishedSnapshotsChecked: 0 }, warning: '发现问题，交编辑器修复；教材尚未合格' }, gate: { ok: false, issues: ['missing completionRule'] } })); const v = render(<PromptFlowStepDetails client={c} flowId="flow-1" step={d.record}/>); await waitFor(() => expect(v.container.querySelector('.flow-warning')).toHaveTextContent('发现问题，交编辑器修复')); expect(screen.getByText('input-hash')).toBeInTheDocument(); });
it('a fresh explicit run after a terminal run receives a new key and updates the selected flow', async () => {
  const c = client(); c.start = vi.fn().mockResolvedValueOnce(run('flow-1')).mockResolvedValueOnce(run('flow-2'));
  mount(c); await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button', { name: '运行流程试跑' })); await screen.findByText('flow-1');
  await useExampleFlowInput(); fireEvent.click(screen.getByRole('button', { name: '运行流程试跑' })); await screen.findByText('flow-2');
  expect(vi.mocked(c.start).mock.calls[0]![0].clientRequestId).not.toBe(vi.mocked(c.start).mock.calls[1]![0].clientRequestId);
});
it('cleans polling on unmount and discards late run GET responses', async () => {
  vi.useFakeTimers(); const c = client(); let resolve!: (value: ReturnType<typeof run>) => void;
  c.get = vi.fn(() => new Promise<ReturnType<typeof run>>(r => { resolve = r; }));
  const v = mount(c, '/author/prompts?flowId=old'); await act(async () => { await Promise.resolve(); });
  expect(c.get).toHaveBeenCalledTimes(1); v.unmount();
  await act(async () => resolve(run('old', 'running'))); await act(async () => vi.advanceTimersByTime(5000));
  expect(c.get).toHaveBeenCalledTimes(1);
});it('server rejection is actionable and never offers an unknown-key retry', async () => {
  const c = client(); c.start = vi.fn(async () => { throw new ApiError(400, 'INVALID_FLOW_CONTEXT', 'startContext.plan.identity 冲突'); });
  mount(c); await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button', { name: '运行流程试跑' })); await screen.findByText('startContext.plan.identity 冲突');
  expect(screen.queryByRole('button', { name: '确认本次流程提交（同 key 原输入）' })).not.toBeInTheDocument(); expect(c.start).toHaveBeenCalledTimes(1);
});
it('saving, activating and restoring transfer configuration send independent CAS inputs', async () => {
  const c = client(); mount(c); await openOutline();
  fireEvent.change(screen.getByLabelText('处理显示名称'), { target: { value: '本地新名称' } });
  fireEvent.click(screen.getByRole('button', { name: '保存处理草稿' })); await screen.findByText('处理草稿已保存，尚未启用。');
  expect(c.activate).not.toHaveBeenCalled(); expect(c.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ expectedDraftRevisionId: null }));
  fireEvent.click(screen.getByRole('button', { name: '启用处理草稿' })); await screen.findByText('处理草稿已启用，仅用于后续新流程。');
  expect(c.activate).toHaveBeenCalledWith({ expectedDraftRevisionId: 'draft-2', expectedActiveRevisionId: 'builtin-flow-default' });
  fireEvent.click(screen.getByRole('button', { name: '恢复处理为草稿' })); await screen.findByText('已恢复处理草稿，尚未启用。');
  expect(c.restore).toHaveBeenCalledWith({ expectedDraftRevisionId: null, revisionId: 'builtin-flow-default' }); expect(c.start).not.toHaveBeenCalled();
});
it('detail response for the wrong step in the correct flow is refused', async () => {
  const c = client(); c.step = vi.fn(async () => detail('flow-1', 4)); render(<PromptFlowStepDetails client={c} flowId="flow-1" step={run().steps[3]!}/>);
  await screen.findByText('步骤身份不匹配，已拒绝显示。'); expect(screen.queryByText('input-hash')).not.toBeInTheDocument();
});
it('detail response for the wrong flow with the correct step name is refused', async () => {
  const c = client(); c.step = vi.fn(async () => ({ ...detail('different'), stepId: 'flow-1-3', record: { ...detail().record, stepId: 'flow-1-3' } }));
  render(<PromptFlowStepDetails client={c} flowId="flow-1" step={run().steps[3]!}/>); await screen.findByText('步骤身份不匹配，已拒绝显示。'); expect(screen.queryByText('input-hash')).not.toBeInTheDocument();
});
it('late detail for another step of the same flow never replaces the current artifact', async () => {
  const c = client(); let resolve!: (value: ReturnType<typeof detail>) => void;
  c.step = vi.fn().mockImplementationOnce(() => new Promise<ReturnType<typeof detail>>(r => { resolve = r; })).mockResolvedValueOnce({ ...detail('flow-1', 4), output: { current: 'current same-run step' } });
  const v = render(<PromptFlowStepDetails client={c} flowId="flow-1" step={run().steps[3]!}/>);
  v.rerender(<PromptFlowStepDetails client={c} flowId="flow-1" step={run().steps[4]!}/>); await screen.findByText('current same-run step');
  await act(async () => resolve({ ...detail(), output: { obsolete: 'wrong previous step' } })); expect(screen.queryByText(/wrong previous step/)).not.toBeInTheDocument();
});
it('working transfer edits during a run affect only the next submission and keep frozen hashes visible', async () => {
  const c = client(); c.start = vi.fn(async () => run('running', 'running')); c.get = vi.fn(async id => run(id, 'running')); mount(c);
  await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button', { name: '运行流程试跑' })); await screen.findByText('frozen-transfer');
  await openOutline(); fireEvent.click(screen.getByRole('button', { name: '配置与规则' }));
  fireEvent.change(screen.getByLabelText('userBrief 来源'), { target: { value: '1' } });
  expect(screen.getByText('frozen-transfer')).toBeInTheDocument(); expect(screen.getByRole('button', { name: '运行流程试跑' })).toBeDisabled();
  expect(vi.mocked(c.start).mock.calls[0]![0].transferBundle.steps['outline-input-transfer'].safeOps[0]).toMatchObject({ source: 'flow.seed', pointer: '/userBrief' });
});
it('invalid explicit history JSON prevents preview and POST with no sample fallback', async () => {
  const { c } = mount(); fireEvent.click(await screen.findByLabelText('使用用户明确提供的摘要（不表示完成或掌握）'));
  fireEvent.change(screen.getByLabelText('显式教学摘要 JSON'), { target: { value: '{broken' } });
  await useExampleFlowInput(); fireEvent.click(screen.getByRole('button', { name: '预览流程范围（0 AI）' })); await screen.findByText(/有效 JSON/); expect(c.preview).not.toHaveBeenCalled(); expect(c.start).not.toHaveBeenCalled();
});
it('a preview resolving after changing the start node is ignored', async () => {
  const c = client(); let resolve!: (value: typeof preview) => void; c.preview = vi.fn(() => new Promise<typeof preview>(r => { resolve = r; })); mount(c);
  await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button', { name: '预览流程范围（0 AI）' })); fireEvent.change(screen.getByLabelText('流程起点'), { target: { value: 'activity-editor' } });
  await act(async () => resolve(preview)); expect(screen.queryByRole('region', { name: '流程范围预览' })).not.toBeInTheDocument(); expect(screen.queryByText(/最多 6 次/)).not.toBeInTheDocument();
});
import { workspace as flowWorkspaceFixture } from './flow-test-fixtures.js';
it.each(['save', 'activate', 'restore'] as const)('review R2: deferred %s adopts revision metadata while retaining newer working label and mapping', async operation => {
  const c = client(); const base = structuredClone(flowWorkspaceFixture), first = structuredClone(base.active.bundle);
  first.steps['outline-input-transfer'].label = 'saved request A';
  const savedDraft = { revisionId: 'review-draft-a', transferHash: 'hash-a', bundle: first };
  if (operation === 'activate') { base.draft = savedDraft; c.workspace = vi.fn(async () => base); }
  let resolve!: (value: typeof base) => void;
  const deferred = new Promise<typeof base>(done => { resolve = done; });
  if (operation === 'save') c.saveDraft = vi.fn(() => deferred);
  if (operation === 'activate') c.activate = vi.fn(() => deferred);
  if (operation === 'restore') c.restore = vi.fn(() => deferred);
  mount(c); await openOutline();
  if (operation === 'save') fireEvent.change(screen.getByLabelText('处理显示名称'), { target: { value: 'saved request A' } });
  fireEvent.click(screen.getByRole('button', { name: operation === 'save' ? '保存处理草稿' : operation === 'activate' ? '启用处理草稿' : '恢复处理为草稿' }));
  expect(screen.getByLabelText('处理显示名称')).toBeEnabled();
  fireEvent.change(screen.getByLabelText('处理显示名称'), { target: { value: 'newer working B' } });
  fireEvent.change(screen.getByLabelText('userBrief 来源'), { target: { value: '1' } });
  const response = { ...base, draft: savedDraft, ...(operation === 'activate' ? { active: savedDraft } : {}) };
  await act(async () => resolve(response));
  expect(screen.getByLabelText('处理显示名称')).toHaveValue('newer working B'); expect(screen.getByLabelText('userBrief 来源')).toHaveValue('1');
  expect(screen.getByText('Working：有未保存修改')).toBeInTheDocument(); expect(screen.getAllByText('review-draft-a').length).toBeGreaterThan(0); expect(screen.getByRole('button', { name: '启用处理草稿' })).toBeDisabled(); expect(c.start).not.toHaveBeenCalled();
});
it('review minor: compat selector shortcuts address only actual graph steps', async () => {
  mount(); fireEvent.change(await screen.findByLabelText('流程分支'), { target: { value: 'compat-version' } });
  expect(screen.getByRole('button', { name: '编辑 版本选择器', hidden: true })).toBeInTheDocument(); expect(screen.queryByRole('button', { name: '编辑 槽选择器', hidden: true })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '编辑 版本选择器', hidden: true })); expect(screen.getByLabelText('版本选择方式')).toBeInTheDocument();
});
it('review minor: flow detail sections use honest ordinary button semantics', async () => {
  mount(); await openOutline();
  expect(screen.getByRole('group', { name: '流程步骤分区' })).toBeInTheDocument();
  const button = screen.getByRole('button', { name: '输入与输出' }); fireEvent.click(button); expect(button).toHaveAttribute('aria-pressed', 'true'); expect(screen.getByText(/示例说明.*不是本次执行产物/)).toBeInTheDocument();
});
it('B1: run stays visible while preview and starting selectors remain reachable in settings', async () => {
  mount(); const button = await screen.findByRole('button', { name: '运行流程试跑' });
  expect(button.closest('details')).toBeNull(); expect(screen.getByRole('button', { name: '预览流程范围（0 AI）' }).closest('details')).not.toBeNull();
  expect(screen.getByLabelText('流程起点')).toBeInTheDocument(); expect(screen.getByText('高级输入与预览结果').closest('details')).not.toHaveAttribute('open');
});
function compatRun(id = 'restored-compat') {
  const value = run(id), base = value.steps[0]!;
  return { ...value, flowKind: 'compat-version' as const, startNodeId: 'learning-design' as const,
    steps: flowWorkspaceFixture.registry['compat-version'].steps.map((template, index) => ({ ...base, ...template, stepId: `${id}-${index}`, status: 'succeeded' as const })) };
}
it('U1: restored compat record keeps its graph while direct launch describes the actual next form payload', async () => {
  const c = client(); c.get = vi.fn(async id => id === 'restored-compat' ? compatRun(id) : run(id));
  mount(c, '/author/prompts?flowId=restored-compat'); await screen.findByRole('button', { name: '学习设计' });
  const launch = screen.getByRole('group', { name: '下一次流程运行' });
  expect(launch).toHaveTextContent('逐活动生成（仅当前活动）'); expect(launch).toHaveTextContent('课程设计');
  expect(screen.getByText(/正在查看的本次记录：整版生成（兼容）/)).toBeInTheDocument();
  await useExampleFlowInput(); fireEvent.click(within(launch).getByRole('button', { name: '运行流程试跑' }));
  await waitFor(() => expect(c.start).toHaveBeenCalledWith(expect.objectContaining({ flowKind: 'adaptive-activity', startNodeId: 'course-contract' })));
});
it('U1: changing the next branch after a terminal run changes launch scope without replacing the frozen graph', async () => {
  const c = client(); mount(c, '/author/prompts?flowId=flow-1'); await screen.findByRole('button', { name: '活动定稿' });
  fireEvent.change(screen.getByLabelText('流程分支'), { target: { value: 'compat-version' } });
  const launch = screen.getByRole('group', { name: '下一次流程运行' }); expect(launch).toHaveTextContent('整版生成（兼容）'); expect(launch).toHaveTextContent('学习设计');
  expect(screen.getByRole('button', { name: '活动定稿' })).toBeInTheDocument(); expect(screen.getByText(/正在查看的本次记录：逐活动生成/)).toBeInTheDocument();
  await useExampleFlowInput(); fireEvent.click(within(launch).getByRole('button', { name: '运行流程试跑' })); await waitFor(() => expect(c.start).toHaveBeenCalledWith(expect.objectContaining({ flowKind: 'compat-version', startNodeId: 'learning-design' })));
});
it('U1: unknown confirmation describes and resubmits the frozen original branch and start after later form edits', async () => {
  const c = client(); c.start = vi.fn().mockRejectedValueOnce(new Error('unknown response')).mockResolvedValueOnce(compatRun('confirmed')); mount(c);
  fireEvent.change(await screen.findByLabelText('流程分支'), { target: { value: 'compat-version' } }); fireEvent.change(screen.getByLabelText('流程起点'), { target: { value: 'version-content' } });
  await useExampleFlowInput(); fireEvent.click(screen.getByRole('button', { name: '运行流程试跑' })); await screen.findByText(/提交结果未确认/);
  fireEvent.change(screen.getByLabelText('流程分支'), { target: { value: 'adaptive-activity' } });
  const launch = screen.getByRole('group', { name: '下一次流程运行' }); expect(launch).toHaveTextContent('确认原提交'); expect(launch).toHaveTextContent('整版生成（兼容）'); expect(launch).toHaveTextContent('版本创作');
  expect(screen.getByLabelText('流程分支')).toHaveValue('adaptive-activity'); fireEvent.click(within(launch).getByRole('button', { name: '确认本次流程提交（同 key 原输入）' }));
  await waitFor(() => expect(c.start).toHaveBeenCalledTimes(2)); const calls = vi.mocked(c.start).mock.calls; expect(calls[1]![0]).toEqual(calls[0]![0]); expect(calls[1]![0]).toMatchObject({ flowKind: 'compat-version', startNodeId: 'version-content' });
});
function mountUser(c = client()) { render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>); return c; }
it('user course: default visible sentence maps untouched into existing custom course seed without editing advanced JSON', async () => {
 const c=mountUser(); const brief=await screen.findByLabelText('你想学什么'); expect(brief.closest('details')).toBeNull(); const original='  我想从零学会做清晰的工作汇报。\n请循序渐进。  '; fireEvent.change(brief,{target:{value:original}});
 fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'})); await waitFor(()=>expect(c.start).toHaveBeenCalledTimes(1)); expect(vi.mocked(c.start).mock.calls[0]![0]).toMatchObject({flowKind:'adaptive-activity',startNodeId:'course-contract',contextSource:'custom',startContext:{courseId:'workbench-user-course',draftRevision:0,seed:{seed:original,references:[],source:'user'}}}); expect(screen.queryByLabelText('流程自定义起始 JSON')).not.toBeInTheDocument();
});
it('user course: whitespace blocks both preview and new POST with a clear input error',async()=>{
 const c=mountUser(); fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:' \n\t '}}); fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'})); await screen.findByRole('alert'); expect(screen.getByRole('alert')).toHaveTextContent('请先写一句你想学习的课程需求'); expect(c.start).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button',{name:'预览流程范围（0 AI）'})); await screen.findByRole('alert'); expect(c.preview).not.toHaveBeenCalled();
});
it('user course: other starts and compat never reuse simple text; returning retains text and explicit JSON remains intact',async()=>{
 const c=mountUser(); fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'keep my sentence'}}); fireEvent.change(screen.getByLabelText('流程起点'),{target:{value:'course-outline'}}); expect(screen.queryByLabelText('你想学什么')).not.toBeInTheDocument(); expect(screen.getByLabelText('流程输入来源')).toHaveValue('example'); fireEvent.click(screen.getByRole('button',{name:'预览流程范围（0 AI）'})); await waitFor(()=>expect(c.preview).toHaveBeenCalledTimes(1)); expect(vi.mocked(c.preview).mock.calls[0]![0]).toMatchObject({startNodeId:'course-outline',contextSource:'example'}); expect(vi.mocked(c.preview).mock.calls[0]![0]).not.toHaveProperty('startContext');
 fireEvent.change(screen.getByLabelText('流程起点'),{target:{value:'course-contract'}}); fireEvent.change(screen.getByLabelText('流程输入来源'),{target:{value:'simple'}}); expect(screen.getByLabelText('你想学什么')).toHaveValue('keep my sentence'); fireEvent.change(screen.getByLabelText('流程分支'),{target:{value:'compat-version'}}); expect(screen.queryByLabelText('你想学什么')).not.toBeInTheDocument(); expect(screen.queryByRole('option',{name:'一句课程需求'})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('流程输入来源'),{target:{value:'custom'}}); fireEvent.change(screen.getByLabelText('流程自定义起始 JSON'),{target:{value:'{"actual":"advanced"}'}}); fireEvent.click(screen.getByRole('button',{name:'预览流程范围（0 AI）'})); await waitFor(()=>expect(c.preview).toHaveBeenCalledTimes(2)); expect(vi.mocked(c.preview).mock.calls[1]![0]).toMatchObject({flowKind:'compat-version',contextSource:'custom',startContext:{actual:'advanced'}});
});
it('user course: editing a sentence rejects a late preview and clears an accepted old preview',async()=>{
 const c=client(); let resolve!:(value:typeof preview)=>void; c.preview=vi.fn().mockImplementationOnce(()=>new Promise<typeof preview>(r=>resolve=r)).mockResolvedValueOnce({...preview,contextSource:'custom'}); mountUser(c); fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'old sentence'}}); fireEvent.click(screen.getByRole('button',{name:'预览流程范围（0 AI）'})); fireEvent.change(screen.getByLabelText('你想学什么'),{target:{value:'new sentence'}}); await act(async()=>resolve({...preview,contextSource:'custom'})); expect(screen.queryByRole('region',{name:'流程范围预览'})).not.toBeInTheDocument(); fireEvent.click(screen.getByRole('button',{name:'预览流程范围（0 AI）'})); await screen.findByRole('region',{name:'流程范围预览'}); fireEvent.change(screen.getByLabelText('你想学什么'),{target:{value:'latest sentence'}}); expect(screen.queryByRole('region',{name:'流程范围预览'})).not.toBeInTheDocument();
});
it('user course: unknown confirmation retains original sentence/key despite clearing text and changing the start',async()=>{
 const c=client(); c.start=vi.fn().mockRejectedValueOnce(new Error('unknown response')).mockResolvedValueOnce(run('confirmed')); mountUser(c); fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'frozen original sentence'}}); fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'})); await screen.findByText(/提交结果未确认/); fireEvent.change(screen.getByLabelText('你想学什么'),{target:{value:''}}); fireEvent.change(screen.getByLabelText('流程起点'),{target:{value:'activity-editor'}}); fireEvent.click(screen.getByRole('button',{name:'确认本次流程提交（同 key 原输入）'})); await waitFor(()=>expect(c.start).toHaveBeenCalledTimes(2)); const calls=vi.mocked(c.start).mock.calls; expect(calls[1]![0]).toEqual(calls[0]![0]); expect(calls[1]![0].startContext).toMatchObject({seed:{seed:'frozen original sentence'}});
});
