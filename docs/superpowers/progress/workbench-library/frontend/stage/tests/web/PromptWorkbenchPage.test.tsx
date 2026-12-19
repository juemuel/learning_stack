// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installDialogTestShim } from './dialog-test-shim.js';
import { PromptWorkbenchPage } from '../../src/web/pages/PromptWorkbenchPage.js';
import type { PromptClient } from '../../src/web/api/prompt-client.js';
import { PROMPT_NODE_IDS, type PromptWorkspace, type PromptTrial } from '../../src/shared/prompt-contracts.js';
const bundle={schemaVersion:1 as const,baseProfile:'accepted' as const,texts:{style:'原指导',protected:'固定 schema'}};
const revision={revisionId:'r1',bundleHash:'hash1',bundle};
const workspace:PromptWorkspace={nodes:PROMPT_NODE_IDS.map(id=>({id,title:id,purpose:'用途',condition:'固定条件',inputSources:['真实输入'],outputDescription:'JSON',retryDescription:'既有重试',exampleContext:{seed:'示例'}})),edges:[{from:'activity-draft',to:'activity-editor',condition:'初稿后编辑'}],parts:[{key:'style',title:'教学指导',editable:true,nodeIds:['course-contract','activity-editor'],variables:['seed']},{key:'protected',title:'输出保护',editable:false,nodeIds:['course-contract'],variables:[]}],defaults:revision,active:revision,draft:null,history:[{revisionId:'builtin-default',bundleHash:'hash1',title:'已接受默认',sourceCommit:'3653eb9b',createdAt:null,baseProfile:'accepted',builtin:true}],provider:{configured:true,model:'model'}};
const terminal:PromptTrial={trialId:'trial-1',nodeId:'course-contract',bundleHash:'hash1',requestHash:'request-hash',model:'model',contextSource:'example',status:'succeeded',startedAt:null,finishedAt:null,durationMilliseconds:42,rawResponse:'{"real":"response"}',responseHash:'response-hash',parsedOutput:{real:'response'},validation:{status:'shape-passed',issues:[]},error:null};
function client():PromptClient{return {workspace:vi.fn(async()=>structuredClone(workspace)),saveDraft:vi.fn(async input=>({...workspace,draft:{...revision,revisionId:'r2',bundle:input.bundle}})),activate:vi.fn(async()=>({...workspace,active:{...revision,revisionId:'r2'},draft:{...revision,revisionId:'r2'}})),restore:vi.fn(async()=>({...workspace,draft:revision})),preview:vi.fn(async input=>({nodeId:input.nodeId,bundleHash:'hash1',request:{system:'实际 system',user:'实际 user'},contextSource:'example' as const,warnings:[]})),startTrial:vi.fn(async()=>({...terminal,status:'queued' as const,rawResponse:null})),getTrial:vi.fn(async()=>terminal)};}
function mount(c:PromptClient,path='/author/prompts'){render(<MemoryRouter initialEntries={[path]}><PromptWorkbenchPage client={c} flowClient={flowClientFixture()}/></MemoryRouter>);}
async function open(c:PromptClient) { mount(c); await userEvent.click(await screen.findByRole("button",{name:"课程设计"})); await userEvent.click(screen.getByRole('button',{name:'提示词'})); fireEvent.click(screen.getByText(/^配置 ·/)); await userEvent.click(screen.getByText("更多操作")); }
let restoreDialog: () => void;
beforeEach(() => { restoreDialog = installDialogTestShim(); });
async function useExampleFlowInput() {
  const source = await screen.findByLabelText('流程输入来源');
  if ((source as HTMLSelectElement).value === 'simple') fireEvent.change(source, { target: { value: 'example' } });
}
afterEach(() => { cleanup(); restoreDialog(); });
it('configuration JSON preview separates dirty working, active and saved draft without saving or generation', async () => {
  const c = client(); c.workspace = vi.fn(async () => ({ ...workspace, draft: { ...revision, revisionId: 'preview-draft', bundleHash: 'saved-draft-hash', bundle: { ...bundle, texts: { ...bundle.texts, style: 'saved draft content' } } } })); mount(c);
  fireEvent.click(await screen.findByRole('button', { name: '课程设计' })); fireEvent.click(screen.getByRole('button',{name:'提示词'})); fireEvent.change(screen.getByLabelText('教学指导'), { target: { value: 'unsaved working content' } });
  fireEvent.click(screen.getByText(/^配置 ·/)); const trigger = screen.getByRole('button', { name: '预览配置文件' }); fireEvent.click(trigger); const dialog = screen.getByRole('dialog', { name: '配置文件预览' }), modal = within(dialog);
  fireEvent.click(modal.getByRole('button', { name: '原始 JSON' })); expect(JSON.parse(modal.getByLabelText('配置 JSON').textContent!).texts.style).toBe('unsaved working content'); expect(modal.getByText(/未保存编辑/)).toBeInTheDocument(); expect(modal.queryByText('saved-draft-hash')).not.toBeInTheDocument();
  fireEvent.change(modal.getByLabelText('预览内容'), { target: { value: 'active' } }); fireEvent.click(modal.getByRole('button', { name: '原始 JSON' })); fireEvent.click(modal.getByText('版本信息')); expect(JSON.parse(modal.getByLabelText('配置 JSON').textContent!).texts.style).toBe('原指导'); expect(modal.getByText('r1')).toBeInTheDocument();
  fireEvent.change(modal.getByLabelText('预览内容'), { target: { value: 'draft' } }); fireEvent.click(modal.getByRole('button', { name: '原始 JSON' })); fireEvent.click(modal.getByText('版本信息')); expect(JSON.parse(modal.getByLabelText('配置 JSON').textContent!).texts.style).toBe('saved draft content'); expect(modal.getByText('saved-draft-hash')).toBeInTheDocument();
  fireEvent.click(modal.getByRole('button', { name: '关闭配置预览' })); expect(trigger).toHaveFocus(); expect(screen.getByLabelText('教学指导')).toHaveValue('unsaved working content'); expect(c.saveDraft).not.toHaveBeenCalled(); expect(c.activate).not.toHaveBeenCalled(); expect(c.restore).not.toHaveBeenCalled(); expect(c.preview).not.toHaveBeenCalled(); expect(c.startTrial).not.toHaveBeenCalled();
});
it('fixed nodes and protection are visible; shared edits survive selection and remain inactive',async()=>{const c=client();await open(c);await screen.findByRole('button',{name:'课程设计'});fireEvent.click(screen.getByRole('button',{name:'编辑下次输入'}));fireEvent.click(screen.getByText('辅助提示词节点'));expect(PROMPT_NODE_IDS.every(id=>screen.getByRole('button',{name:id}))).toBe(true);expect(screen.getByText('固定 schema')).toBeInTheDocument();const user=userEvent.setup();await user.clear(screen.getByLabelText('教学指导'));await user.type(screen.getByLabelText('教学指导'),'改进');await user.click(screen.getByRole('button',{name:'教学编辑'}));await user.click(screen.getByRole('button',{name:'提示词'}));expect(screen.getByLabelText('教学指导')).toHaveValue('改进');expect(screen.getByRole('button',{name:'启用已保存草稿'})).toBeDisabled();expect(c.startTrial).not.toHaveBeenCalled();expect(c.preview).not.toHaveBeenCalled();});
it('explicit preview passes working edits and displays actual requests without AI trial',async()=>{const c=client();await open(c);const user=userEvent.setup();await screen.findByLabelText('教学指导');await user.click(screen.getByRole('button',{name:'测试效果'}));await user.click(screen.getByRole('button',{name:'预览实际请求'}));expect(await screen.findByText('实际 system')).toBeInTheDocument();expect(screen.getByText('实际 user')).toBeInTheDocument();expect(screen.getAllByText(/示例上下文/).length).toBeGreaterThan(0);expect(c.startTrial).not.toHaveBeenCalled();});
it('save conflict preserves working and blocks restore instead of dropping edits',async()=>{const c=client();c.saveDraft=vi.fn(async()=>{throw new Error('草稿版本冲突');});await open(c);const user=userEvent.setup();await screen.findByLabelText('教学指导');await user.type(screen.getByLabelText('教学指导'),'新内容');await user.click(screen.getByRole('button',{name:'保存草稿'}));expect(await screen.findByRole('alert')).toHaveTextContent('草稿版本冲突');expect(screen.getByLabelText('教学指导')).toHaveValue('原指导新内容');expect(screen.getByRole('button',{name:'恢复为草稿'})).toBeDisabled();expect(c.activate).not.toHaveBeenCalled();});
it('saving is separate from activation; restore only creates a draft',async()=>{const c=client();await open(c);const user=userEvent.setup();await screen.findByLabelText('教学指导');await user.type(screen.getByLabelText('教学指导'),'新内容');await user.click(screen.getByRole('button',{name:'保存草稿'}));expect(await screen.findByText('草稿已保存，尚未启用。')).toBeInTheDocument();expect(c.activate).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'启用已保存草稿'})).toBeEnabled();await user.click(screen.getByRole('button',{name:'恢复为草稿'}));expect(await screen.findByText('已恢复为草稿，尚未启用。')).toBeInTheDocument();expect(c.activate).not.toHaveBeenCalled();});
it('one explicit trial POST polls GET and presents raw result without quality claims',async()=>{const c=client();await open(c);const user=userEvent.setup();await screen.findByLabelText('教学指导');await user.click(screen.getByRole('button',{name:'测试效果'}));await user.click(screen.getByRole('button',{name:'真实试跑当前节点（1次AI调用）'}));expect(await screen.findByText(terminal.rawResponse!)).toBeInTheDocument();expect(c.startTrial).toHaveBeenCalledTimes(1);expect(c.getTrial).toHaveBeenCalled();expect(screen.getAllByText(/未作完整教学验收/).length).toBeGreaterThan(0);expect(screen.getByText('response-hash')).toBeInTheDocument();});
it('refresh with trialId only reads existing trial; provider missing disables external trial',async()=>{const c=client();c.workspace=vi.fn(async()=>({...workspace,provider:{configured:false,model:null}}));mount(c,'/author/prompts?trialId=trial-1');await screen.findByText(terminal.rawResponse!);expect(c.startTrial).not.toHaveBeenCalled();expect(c.getTrial).toHaveBeenCalledWith('trial-1');expect(screen.getByRole('button',{name:'真实试跑当前节点（1次AI调用）'})).toBeDisabled();});
it('unknown trial response retries explicitly with same clientRequestId and never auto POSTs',async()=>{const c=client();c.startTrial=vi.fn().mockRejectedValueOnce(new Error('network unknown')).mockResolvedValueOnce(terminal);await open(c);const user=userEvent.setup();await screen.findByLabelText('教学指导');await user.click(screen.getByRole('button',{name:'测试效果'}));await user.click(screen.getByRole('button',{name:'真实试跑当前节点（1次AI调用）'}));await screen.findByRole('alert');expect(c.startTrial).toHaveBeenCalledTimes(1);await user.click(screen.getByRole('button',{name:'测试效果'}));await user.click(screen.getByRole('button',{name:'确认本次提交结果（同一请求）'}));await screen.findByText(terminal.rawResponse!);const calls=vi.mocked(c.startTrial).mock.calls;expect(calls[0]![0].clientRequestId).toBe(calls[1]![0].clientRequestId);});

it('activation conflicts preserve saved draft and do not claim success', async () => {
  const c = client();
  c.workspace = vi.fn(async () => ({ ...workspace, draft: { ...revision, revisionId: 'draft-other', bundle: { ...bundle, texts: { ...bundle.texts, style: '已存草稿' } } } }));
  c.activate = vi.fn(async () => { throw new Error('生效版本冲突'); });
  await open(c); const user = userEvent.setup();
  await screen.findByLabelText('教学指导');
  await user.click(screen.getByRole('button', { name: '启用已保存草稿' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('生效版本冲突');
  expect(screen.getByLabelText('教学指导')).toHaveValue('已存草稿');
  expect(screen.queryByText('已启用保存的草稿，后续新操作使用此配置。')).not.toBeInTheDocument();
  expect(c.activate).toHaveBeenCalledWith({ expectedDraftRevisionId: 'draft-other', expectedActiveRevisionId: 'r1' });
});
it('invalid custom context blocks preview and trial before any request', async () => {
  const c = client(); await open(c); const user = userEvent.setup();
  await screen.findByLabelText('教学指导');
  await user.click(screen.getByRole('button',{name:'测试效果'}));
  await user.click(screen.getByLabelText('使用自定义 JSON 上下文'));
  await user.clear(screen.getByLabelText('自定义上下文'));
  await user.type(screen.getByLabelText('自定义上下文'), 'invalid json');
  await user.click(screen.getByRole('button', { name: '预览实际请求' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('不是有效 JSON');
  expect(c.preview).not.toHaveBeenCalled();
  expect(c.startTrial).not.toHaveBeenCalled();
});
it('pending trial polling stops when the page unmounts', async () => {
  const c = client(); c.getTrial = vi.fn(async () => ({ ...terminal, status: 'running' as const }));
  mount(c, '/author/prompts?trialId=trial-1');
  await waitFor(() => expect(c.getTrial).toHaveBeenCalledTimes(1));
  cleanup();
  await new Promise(resolve => setTimeout(resolve, 1100));
  expect(c.getTrial).toHaveBeenCalledTimes(1);
  expect(c.startTrial).not.toHaveBeenCalled();
});

it('canvas starts without a sidebar; closing and reopening retains edits and returns focus', async () => {
  const c=client(); mount(c); const user=userEvent.setup();
  const button=await screen.findByRole('button',{name:'课程设计'});
  expect(screen.queryByRole('complementary',{name:'流程步骤侧栏'})).not.toBeInTheDocument();
  await user.click(button); await user.click(screen.getByRole('button',{name:'提示词'})); await user.type(screen.getByLabelText('教学指导'),'保留');
  await user.click(screen.getByRole('button',{name:'关闭流程步骤详情'}));
  expect(screen.queryByRole('complementary',{name:'流程步骤侧栏'})).not.toBeInTheDocument();
  expect(button).toHaveFocus(); await user.click(button); await user.click(screen.getByRole('button',{name:'提示词'}));
  expect(screen.getByLabelText('教学指导')).toHaveValue('原指导保留');
  await user.keyboard('{Escape}'); expect(button).toHaveFocus();
  expect(c.startTrial).not.toHaveBeenCalled();
});
it('refreshing a trial opens its actual node sidebar without generating again', async () => {
  const c=client(); c.getTrial=vi.fn(async()=>({...terminal,nodeId:'activity-editor' as const}));
  mount(c,'/author/prompts?trialId=trial-1');
  await screen.findByRole('complementary',{name:'流程步骤侧栏'});
  expect(screen.getByRole('button',{name:'教学编辑'})).toHaveAttribute('aria-pressed','true');
  expect(await screen.findByText(terminal.rawResponse!)).toBeInTheDocument();
  expect(c.startTrial).not.toHaveBeenCalled();
});

it('sidebar separator resizes on pointer drag, clamps, ends and preserves width on reopening', async () => {
  const c=client(); await open(c); const user=userEvent.setup();
  const handle=screen.getByRole('separator',{name:'调整节点侧栏宽度'});
  const pointer=(kind:string,x:number)=>fireEvent(handle,new MouseEvent(kind,{bubbles:true,button:0,clientX:x}));
  expect(handle).toHaveAttribute('aria-valuenow','420');
  pointer('pointerdown',900); pointer('pointermove',750);
  expect(handle).toHaveAttribute('aria-valuenow','570');
  pointer('pointerup',750); pointer('pointermove',500);
  expect(handle).toHaveAttribute('aria-valuenow','570');
  await user.click(screen.getByRole('button',{name:'关闭流程步骤详情'}));
  await user.click(screen.getByRole('button',{name:'课程设计'})); fireEvent.click(screen.getByRole('button',{name:'提示词'}));
  expect(screen.getByRole('separator',{name:'调整节点侧栏宽度'})).toHaveAttribute('aria-valuenow','570');
  const next=screen.getByRole('separator',{name:'调整节点侧栏宽度'});
  fireEvent(next,new MouseEvent('pointerdown',{bubbles:true,button:0,clientX:600}));
  fireEvent(next,new MouseEvent('pointermove',{bubbles:true,clientX:-5000}));
  expect(Number(next.getAttribute('aria-valuenow'))).toBe(Number(next.getAttribute('aria-valuemax')));
  fireEvent(next,new MouseEvent('pointercancel',{bubbles:true}));
  fireEvent(next,new MouseEvent('pointermove',{bubbles:true,clientX:9000}));
  expect(Number(next.getAttribute('aria-valuenow'))).toBe(Number(next.getAttribute('aria-valuemax')));
  expect(c.preview).not.toHaveBeenCalled(); expect(c.startTrial).not.toHaveBeenCalled();
});
it('sidebar resize separator supports keyboard adjustment and default reset without stealing open focus', async () => {
  const c=client(); mount(c); const user=userEvent.setup();
  await user.click(await screen.findByRole('button',{name:'课程设计'})); fireEvent.click(screen.getByRole('button',{name:'提示词'}));
  expect(screen.getByRole('button',{name:'关闭流程步骤详情'})).toHaveFocus();
  const handle=screen.getByRole('separator',{name:'调整节点侧栏宽度'});
  handle.focus(); await user.keyboard('{ArrowLeft}'); expect(handle).toHaveAttribute('aria-valuenow','444');
  await user.keyboard('{ArrowRight}'); expect(handle).toHaveAttribute('aria-valuenow','420');
  await user.keyboard('{ArrowLeft}{Home}'); expect(handle).toHaveAttribute('aria-valuenow','420');
  await user.keyboard('{Escape}'); expect(screen.getByRole('button',{name:'课程设计'})).toHaveFocus();
});


it('sidebar effective width clamps when viewport narrows and preserves preferred width when it grows', async () => {
  const c=client(); await open(c); const handle=screen.getByRole('separator',{name:'调整节点侧栏宽度'});
  const original=window.innerWidth;
  try {
    fireEvent(handle,new MouseEvent('pointerdown',{bubbles:true,button:0,clientX:900}));
    fireEvent(handle,new MouseEvent('pointermove',{bubbles:true,clientX:750}));
    fireEvent(handle,new MouseEvent('pointerup',{bubbles:true,clientX:750}));
    expect(handle).toHaveAttribute('aria-valuenow','570');
    Object.defineProperty(window,'innerWidth',{value:390,configurable:true}); fireEvent(window,new Event('resize'));
    expect(Number(handle.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(390*.92);
    expect(handle).toHaveAttribute('aria-valuemin','220');
    Object.defineProperty(window,'innerWidth',{value:original,configurable:true}); fireEvent(window,new Event('resize'));
    expect(handle).toHaveAttribute('aria-valuenow','570');
  } finally { Object.defineProperty(window,'innerWidth',{value:original,configurable:true}); }
});

it('deferred trial POST immediately replaces old raw with submitting state on its actual node', async () => {
  const c=client(); let resolve!: (trial:PromptTrial)=>void;
  c.startTrial=vi.fn(()=>new Promise<PromptTrial>(done=>{resolve=done;}));
  mount(c,'/author/prompts?trialId=trial-1');const user=userEvent.setup();
  await screen.findByText(terminal.rawResponse!);
  await user.click(screen.getByRole('button',{name:'真实试跑当前节点（1次AI调用）'}));
  expect(within(screen.getByRole('region',{name:'上次试跑'})).getByText(terminal.rawResponse!)).toBeInTheDocument();
  expect(screen.getAllByText('正在提交请求').length).toBeGreaterThan(0);
  expect(screen.getByRole('button',{name:'正在提交请求…'})).toBeDisabled();
  expect(screen.getByText(/独立节点试跑：course-contract/)).toBeInTheDocument();
  await user.click(screen.getByRole('button',{name:'教学编辑'}));
  expect(screen.queryByRole('region',{name:'节点试跑结果'})).not.toBeInTheDocument();
  expect(screen.getByText(/独立节点试跑：course-contract/)).toBeInTheDocument();
  await user.click(screen.getByRole('button',{name:'关闭流程步骤详情'}));
  expect(screen.getByText(/独立节点试跑：course-contract/)).toBeInTheDocument();
  expect(c.startTrial).toHaveBeenCalledTimes(1);resolve(terminal);
});
it('GET interruption is explicitly retryable with GET only and never looks like active generation',async()=>{
  const c=client(); c.getTrial=vi.fn().mockRejectedValueOnce(new Error('temporary read failure')).mockResolvedValueOnce({...terminal,status:'running',startedAt:new Date(Date.now()-4000).toISOString()});
  mount(c,'/author/prompts?trialId=trial-1');const user=userEvent.setup();
  await screen.findByText('状态读取中断，生成状态待确认');
  await user.click(screen.getByRole('button',{name:'重新读取试跑状态'}));
  await screen.findAllByText('AI 生成中，等待模型返回');
  expect(c.getTrial).toHaveBeenCalledTimes(2);expect(c.startTrial).not.toHaveBeenCalled();
});
it.each([['succeeded','shape-failed','已返回，格式未通过'],['failed','not-run','生成失败']])('trial %s/%s has an honest visible terminal status',async(status,shape,label)=>{
 const c=client();c.getTrial=vi.fn(async()=>({...terminal,status:status as PromptTrial['status'],validation:{status:shape as PromptTrial['validation']['status'],issues:['问题']},error:status==='failed'?'gateway failed':null}));
 mount(c,'/author/prompts?trialId=trial-1');expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);expect(c.startTrial).not.toHaveBeenCalled();
});

it('a delayed preview for A cannot appear in B sidebar after selecting a different node',async()=>{
 const c=client();let resolve!: (value:Awaited<ReturnType<PromptClient['preview']>>)=>void;
 c.preview=vi.fn(()=>new Promise<Awaited<ReturnType<PromptClient['preview']>>>(done=>{resolve=done;})); await open(c);const user=userEvent.setup();
 await user.click(screen.getByRole('button',{name:'测试效果'}));
 await user.click(screen.getByRole('button',{name:'预览实际请求'}));
 await user.click(screen.getByRole('button',{name:'教学编辑'}));
 await user.click(screen.getByRole('button',{name:'测试效果'}));
 await act(async()=>resolve({nodeId:'course-contract',bundleHash:'hash1',request:{system:'stale A system',user:'stale A user'},contextSource:'example',warnings:[]}));
 expect(screen.queryByText('stale A system')).not.toBeInTheDocument();
 expect(screen.queryByText('stale A user')).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'教学编辑'})).toHaveAttribute('aria-pressed','true');
 expect(c.startTrial).not.toHaveBeenCalled();
});

import { client as flowClientFixture } from './flow-test-fixtures.js';
it('single business surface keeps independent APIs separate without mode buttons', async()=>{
 const c=client(), flowClient=flowClientFixture(); render(<MemoryRouter><PromptWorkbenchPage client={c} flowClient={flowClient}/></MemoryRouter>);
 await screen.findByRole('region',{name:'流程执行无限画布'}); expect(screen.queryByRole('region',{name:'AI 提示词无限画布'})).not.toBeInTheDocument(); expect(screen.queryByRole('group',{name:'工作台画布模式'})).not.toBeInTheDocument(); expect(c.startTrial).not.toHaveBeenCalled(); expect(flowClient.start).not.toHaveBeenCalled();
});
it('legacy flow mode restores both GET identities without independent or flow POST',async()=>{
 const c=client(), flowClient=flowClientFixture(); render(<MemoryRouter initialEntries={['/author/prompts?flowId=flow-1&trialId=trial-1&mode=flow']}><PromptWorkbenchPage client={c} flowClient={flowClient}/></MemoryRouter>);
 await screen.findByText(terminal.rawResponse!); expect(c.getTrial).toHaveBeenCalledWith('trial-1'); expect(flowClient.get).toHaveBeenCalledWith('flow-1',expect.any(AbortSignal)); expect(c.startTrial).not.toHaveBeenCalled(); expect(flowClient.start).not.toHaveBeenCalled();
});
it('flow working edits and unknown original submission survive independent prompt selection',async()=>{
 const c=client(), flowClient=flowClientFixture(); flowClient.start=vi.fn().mockRejectedValueOnce(new Error('unknown network')).mockResolvedValueOnce(flowRunFixture('confirmed'));
 render(<MemoryRouter><PromptWorkbenchPage client={c} flowClient={flowClient}/></MemoryRouter>); fireEvent.click(await screen.findByRole('button',{name:'课程大纲'})); fireEvent.click(screen.getByText('高级节点详情与处理配置')); fireEvent.click(screen.getByText(/内部处理与检查/)); fireEvent.click(screen.getByRole('button',{name:/准备大纲输入/})); fireEvent.change(screen.getByLabelText('userBrief 来源'),{target:{value:'1'}});
 await useExampleFlowInput(); fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'})); await screen.findByText(/提交结果未确认/); fireEvent.click(screen.getByRole('button',{name:'课程设计'})); fireEvent.click(screen.getByRole('button',{name:'提示词'})); fireEvent.click(screen.getByRole('button',{name:'课程大纲'})); fireEvent.click(screen.getByText('高级节点详情与处理配置')); fireEvent.click(screen.getByText(/内部处理与检查/)); fireEvent.click(screen.getByRole('button',{name:/准备大纲输入/})); expect(screen.getByLabelText('userBrief 来源')).toHaveValue('1');
 fireEvent.click(screen.getByRole('button',{name:'确认本次流程提交（同 key 原输入）'})); await waitFor(()=>expect(flowClient.start).toHaveBeenCalledTimes(2)); const calls=vi.mocked(flowClient.start).mock.calls; expect(calls[1]![0]).toEqual(calls[0]![0]); expect(c.startTrial).not.toHaveBeenCalled();
});
import { useLocation, useSearchParams } from 'react-router-dom';
it('configuration foldout preserves dirty working and preview data across sidebar selection',async()=>{
 const c=client(); await open(c); fireEvent.change(screen.getByLabelText('教学指导'),{target:{value:'new working prompt'}}); expect(screen.getByText(/^配置 ·/)).toHaveTextContent('未保存编辑'); fireEvent.click(screen.getByRole('button',{name:'测试效果'})); const trigger=screen.getByRole('button',{name:'预览配置文件'}); fireEvent.click(trigger); const dialog=screen.getByRole('dialog',{name:'配置文件预览'}); fireEvent.click(within(dialog).getByRole('button',{name:'原始 JSON'})); expect(JSON.parse(within(dialog).getByLabelText('配置 JSON').textContent!).texts.style).toBe('new working prompt'); fireEvent(dialog,new Event('cancel',{cancelable:true})); expect(trigger).toHaveFocus(); fireEvent.click(screen.getByRole('button',{name:'提示词'})); expect(screen.getByLabelText('教学指导')).toHaveValue('new working prompt'); expect(c.startTrial).not.toHaveBeenCalled();
});
import { run as flowRunFixture } from './flow-test-fixtures.js';
function ReviewUrlObserver() { const location=useLocation(); const [params,setParams]=useSearchParams(); return <><output data-testid="review-current-url">{location.pathname}{location.search}</output><button onClick={()=>{const next=new URLSearchParams(params);next.set('inspection','latest');setParams(next);}}>change unrelated query</button><button onClick={()=>{const next=new URLSearchParams(params);next.delete('flowId');setParams(next);}}>clear flow identity</button></>; }
it('review R1: independent trial retains running flow GET identity and refreshes both with GET only',async()=>{
 const c=client(),flowClient=flowClientFixture(); const v=render(<MemoryRouter initialEntries={['/author/prompts?flowId=flow-owned&mode=flow&inspection=original']}><PromptWorkbenchPage client={c} flowClient={flowClient}/><ReviewUrlObserver/></MemoryRouter>); fireEvent.click(await screen.findByRole('button',{name:'课程设计'})); fireEvent.click(screen.getByRole('button',{name:'测试效果'})); fireEvent.click(screen.getByRole('button',{name:'真实试跑当前节点（1次AI调用）'})); await screen.findByText(terminal.rawResponse!); const url=screen.getByTestId('review-current-url').textContent!; const params=new URL(url,'https://test.invalid').searchParams; expect(params.get('flowId')).toBe('flow-owned'); expect(params.get('inspection')).toBe('original'); v.unmount(); const fresh=client(),freshFlow=flowClientFixture(); render(<MemoryRouter initialEntries={[url]}><PromptWorkbenchPage client={fresh} flowClient={freshFlow}/></MemoryRouter>); await screen.findByText(terminal.rawResponse!); expect(fresh.startTrial).not.toHaveBeenCalled(); expect(freshFlow.start).not.toHaveBeenCalled(); expect(fresh.getTrial).toHaveBeenCalledWith('trial-1'); expect(freshFlow.get).toHaveBeenCalledWith('flow-owned',expect.any(AbortSignal));
});
it('review R1: late trial POST preserves latest unrelated query and cannot steal selected business node',async()=>{
 const c=client(),f=flowClientFixture(); let resolve!:(value:PromptTrial)=>void;c.startTrial=vi.fn(()=>new Promise<PromptTrial>(r=>resolve=r)); render(<MemoryRouter initialEntries={['/author/prompts?flowId=flow-owned&mode=prompt&inspection=original']}><PromptWorkbenchPage client={c} flowClient={f}/><ReviewUrlObserver/></MemoryRouter>); fireEvent.click(await screen.findByRole('button',{name:'课程设计'})); fireEvent.click(screen.getByRole('button',{name:'测试效果'})); fireEvent.click(screen.getByRole('button',{name:'真实试跑当前节点（1次AI调用）'})); fireEvent.click(screen.getByRole('button',{name:'教学编辑'})); fireEvent.click(screen.getByRole('button',{name:'change unrelated query'})); await act(async()=>resolve(terminal)); const params=new URL(screen.getByTestId('review-current-url').textContent!,'https://test.invalid').searchParams; expect(params.get('mode')).toBe('prompt');expect(params.get('flowId')).toBe('flow-owned');expect(params.get('inspection')).toBe('latest');expect(params.get('trialId')).toBe('trial-1');expect(screen.getByRole('button',{name:'教学编辑'})).toHaveAttribute('aria-pressed','true');expect(f.start).not.toHaveBeenCalled();
});
it('review R1: removing a flow URL identity never leaves a retained run visibly active',async()=>{
 const c=client(),f=flowClientFixture(); f.get=vi.fn(async id=>flowRunFixture(id,'running'));const v=render(<MemoryRouter initialEntries={['/author/prompts?flowId=flow-owned&mode=flow']}><PromptWorkbenchPage client={c} flowClient={f}/><ReviewUrlObserver/></MemoryRouter>);await waitFor(()=>expect(v.container.querySelector('.flow-node-active')).not.toBeNull());fireEvent.click(screen.getByRole('button',{name:'clear flow identity'}));await waitFor(()=>expect(v.container.querySelector('.flow-node-active')).toBeNull());expect(screen.queryByText('frozen-prompt')).not.toBeInTheDocument();
});
it('review R1: concurrent independent POST completions preserve both identities and latest URL',async()=>{
 const c=client(),f=flowClientFixture();let trialDone!:(value:PromptTrial)=>void,flowDone!:(value:ReturnType<typeof flowRunFixture>)=>void;c.startTrial=vi.fn(()=>new Promise<PromptTrial>(r=>trialDone=r));f.start=vi.fn(()=>new Promise<ReturnType<typeof flowRunFixture>>(r=>flowDone=r));render(<MemoryRouter initialEntries={['/author/prompts?mode=prompt&inspection=original']}><PromptWorkbenchPage client={c} flowClient={f}/><ReviewUrlObserver/></MemoryRouter>);fireEvent.click(await screen.findByRole('button',{name:'课程设计'}));fireEvent.click(screen.getByRole('button',{name:'测试效果'}));fireEvent.click(screen.getByRole('button',{name:'真实试跑当前节点（1次AI调用）'}));await useExampleFlowInput(); fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'}));fireEvent.click(screen.getByRole('button',{name:'change unrelated query'}));await act(async()=>{trialDone(terminal);flowDone(flowRunFixture('flow-concurrent'));});const params=new URL(screen.getByTestId('review-current-url').textContent!,'https://test.invalid').searchParams;expect(params.get('trialId')).toBe('trial-1');expect(params.get('flowId')).toBe('flow-concurrent');expect(params.get('mode')).toBe('prompt');expect(params.get('inspection')).toBe('latest');expect(c.getTrial).toHaveBeenCalledWith('trial-1');expect(f.get).toHaveBeenCalledWith('flow-concurrent',expect.any(AbortSignal));
});
it('review R1: late flow POST merges only flowId and restores GET without changing legacy mode',async()=>{
 const c=client(),f=flowClientFixture();let resolve!:(value:ReturnType<typeof flowRunFixture>)=>void;f.start=vi.fn(()=>new Promise<ReturnType<typeof flowRunFixture>>(r=>resolve=r));render(<MemoryRouter initialEntries={['/author/prompts?mode=prompt&inspection=original']}><PromptWorkbenchPage client={c} flowClient={f}/><ReviewUrlObserver/></MemoryRouter>);await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button',{name:'运行流程试跑'}));fireEvent.click(screen.getByRole('button',{name:'change unrelated query'}));await act(async()=>resolve(flowRunFixture('flow-late')));const params=new URL(screen.getByTestId('review-current-url').textContent!,'https://test.invalid').searchParams;expect(params.get('mode')).toBe('prompt');expect(params.get('flowId')).toBe('flow-late');expect(params.get('inspection')).toBe('latest');expect(f.get).toHaveBeenCalledWith('flow-late',expect.any(AbortSignal));expect(f.start).toHaveBeenCalledTimes(1);expect(c.startTrial).not.toHaveBeenCalled();
});

it.each(['draft', 'active', 'dirty'] as const)('UX U5: source label describes %s working content instead of accepted baseProfile', async source => {
 const c=client(); const draft={...revision,revisionId:'experiment-draft',bundle:{...bundle,texts:{...bundle.texts,style:source==='active'?bundle.texts.style:'experiment guidance'}}}; c.workspace=vi.fn(async()=>({...workspace,draft})); mount(c);
 await screen.findByRole('button',{name:'课程设计'});
 if(source==='dirty'){fireEvent.click(screen.getByRole('button',{name:'课程设计'}));fireEvent.click(screen.getByRole('button',{name:'提示词'}));fireEvent.change(screen.getByLabelText('教学指导'),{target:{value:'new unsaved guidance'}});}
 const summary=screen.getByText(/^配置 ·/, {selector:'summary'}); expect(summary).toHaveTextContent(source==='draft'?'已保存未启用草稿':source==='active'?'当前生效':'未保存编辑'); expect(summary).not.toHaveTextContent('accepted'); fireEvent.click(summary); const state=screen.getByRole('region',{name:'配置状态'}); expect(state).toHaveTextContent('基础配置：accepted'); expect(c.startTrial).not.toHaveBeenCalled(); expect(c.activate).not.toHaveBeenCalled();
});
