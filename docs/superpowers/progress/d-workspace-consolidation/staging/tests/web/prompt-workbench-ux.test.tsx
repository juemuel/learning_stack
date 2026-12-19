// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PromptReadableValue } from '../../src/web/components/PromptReadableValue.js';
import { PromptFlowStepDetails } from '../../src/web/components/PromptFlowStepDetails.js';
import { PromptFlowRunPanel } from '../../src/web/components/PromptFlowRunPanel.js';
import { client, detail, promptBundle, run } from './flow-test-fixtures.js';
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it('UX U6: completed draft is not falsely pending editing and final stage selects its actual final check', async () => {
 const c=client(); render(<MemoryRouter initialEntries={['/author/prompts?flowId=completed']}><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>); await screen.findByRole('button',{name:'活动定稿'}); expect(screen.queryByText('草稿已生成，待编辑')).not.toBeInTheDocument(); expect(screen.getByText(/初稿已生成/)).toBeVisible(); fireEvent.click(screen.getByRole('button',{name:'活动定稿'})); await waitFor(()=>expect(c.step).toHaveBeenCalledWith('completed','completed-24',expect.any(AbortSignal)));
});
function expand(label: RegExp) { const summary = screen.getByText(label, { selector: 'summary' }); const details=summary.closest('details')!; details.open=true; fireEvent(details,new Event('toggle')); }
it('UX U2: real nested lists and long text can be fully read without dropping unknown fields', () => {
 const long = '真实原文'.repeat(200)+'完整结尾';
 render(<PromptReadableValue value={{progression:[{title:'真实进阶',unknown:{keep:'未知字段原值'},description:long}], ...Object.fromEntries(Array.from({length:9},(_,i)=>['extra'+i,'第'+i+'项']))}}/>);
 expand(/进阶.*列表/); expand(/第 1 项/); expand(/unknown.*对象/); expect(screen.getByText('未知字段原值')).toBeVisible(); expand(/description.*完整文字/); expect(screen.getByText(long)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:/显示更多字段/})); expect(screen.getByText('第8项')).toBeVisible(); expect(screen.queryByText('教材合格')).not.toBeInTheDocument();
});
it('UX U2: actual normalization output exposes textbook paragraphs and questions while keeping full JSON', async () => {
 const c=client(), d=detail('actual',23); d.output={activity:{title:'真实教材',contentBlocks:[{type:'prose',paragraphs:['原始教学段落','第二个完整段落']}]},questions:[{prompt:'真实题目',choices:[{text:'原始选项'}],feedback:{correct:'原始反馈'}}],teachingSummary:'真实教学摘要'}; c.step=vi.fn(async()=>d);
 render(<PromptFlowStepDetails client={c} flowId='actual' step={d.record}/>); await screen.findByRole('region',{name:'本次实际输出'});
 expand(/活动.*对象/); expand(/教材内容.*列表/); expand(/第 1 项/); expand(/段落.*列表/); expect(screen.getByText('原始教学段落')).toBeVisible(); expect(screen.getByText('第二个完整段落')).toBeVisible(); expand(/题目.*列表/); expand(/第 1 项.*真实题目/); expect(screen.getByText('真实题目',{selector:'.prompt-readable-text'})).toBeVisible();
 fireEvent.click(screen.getByText('高级执行详情')); fireEvent.click(screen.getByText('实际步骤完整输出')); expect(screen.getByText((_,element)=>element?.tagName==='PRE' && element.textContent===JSON.stringify(d.output,null,2))).toBeVisible(); expect(screen.getByText(/本次试跑.*未发布.*教学质量/)).toBeVisible(); expect(c.start).not.toHaveBeenCalled();
});
it('UX U3: total timing stays based on run across step changes and becomes unconfirmed on read interruption', async () => {
 const now=Date.parse('2026-10-11T00:02:00Z'); vi.spyOn(Date,'now').mockReturnValue(now); const c=client(), first=run('timed','running'); first.startedAt='2026-10-11T00:00:00Z'; first.steps[0]!.startedAt='2026-10-11T00:01:50Z'; first.durationMilliseconds=null; c.get=vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce({...first,activeStepId:first.steps[4]!.stepId,steps:first.steps.map((s,i)=>({...s,status:i===4?'running':'succeeded',startedAt:'2026-10-11T00:01:55Z'}))}).mockRejectedValueOnce(new Error('read offline'));
 render(<MemoryRouter initialEntries={['/author/prompts?flowId=timed']}><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>); await screen.findByText('流程总耗时：120 秒'); fireEvent.click(screen.getByRole('button',{name:'重新读取流程状态（GET）'})); await waitFor(()=>expect(c.get).toHaveBeenCalledTimes(2)); await screen.findByText('流程总耗时：120 秒'); fireEvent.click(screen.getByRole('button',{name:'重新读取流程状态（GET）'})); await screen.findByText('流程总耗时：待确认'); expect(c.start).not.toHaveBeenCalled();
});
it('UX U3: step timing uses real seconds and read interruption stops the running estimate', async () => {
 vi.spyOn(Date,'now').mockReturnValue(Date.parse('2026-10-11T00:01:00Z')); const c=client(), d=detail(); const step={...d.record,status:'running' as const,startedAt:'2026-10-11T00:00:50Z',durationMilliseconds:null};
 const v=render(<PromptFlowStepDetails client={c} flowId={d.flowId} step={step}/>); await screen.findByText('本步骤耗时：10 秒'); v.rerender(<PromptFlowStepDetails client={c} flowId={d.flowId} step={step} readInterrupted/>); expect(screen.getByText('本步骤耗时：待确认')).toBeVisible(); v.rerender(<PromptFlowStepDetails client={c} flowId={d.flowId} step={{...step,status:'succeeded',durationMilliseconds:65045}}/>); expect(screen.getByText('本步骤耗时：65.045 秒')).toBeVisible();
});
it('UX U3: failed step-detail GET makes its ongoing duration unconfirmed', async () => {
 const c=client(),d=detail(); c.step=vi.fn(async()=>{throw new Error('step read offline');}); render(<PromptFlowStepDetails client={c} flowId={d.flowId} step={{...d.record,status:'running',startedAt:new Date(Date.now()-10000).toISOString(),durationMilliseconds:null}}/>); await screen.findByText('step read offline'); expect(screen.getByText('本步骤耗时：待确认')).toBeVisible(); expect(c.start).not.toHaveBeenCalled();
});
it('UX U4: failure reason is visible outside folds and opens exact real failed member without retrying', async () => {
 const c=client(), failed=run('failed','failed'); const target=failed.steps[6]!; target.status='failed'; failed.error={code:'OUTLINE_MISMATCH',stepId:target.stepId,message:'真实类型不一致：target string → number'}; c.get=vi.fn(async()=>failed);
 render(<MemoryRouter initialEntries={['/author/prompts?flowId=failed']}><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>); const alert=await screen.findByRole('alert',{name:'流程失败原因'}); expect(alert.closest('details')).toBeNull(); expect(alert).toHaveTextContent(failed.error.message); fireEvent.click(within(alert).getByRole('button',{name:'查看失败步骤'})); await waitFor(()=>expect(c.step).toHaveBeenCalledWith('failed',target.stepId,expect.any(AbortSignal))); expect(screen.getByRole('heading',{name:'课程大纲'})).toBeVisible(); expect(screen.getByRole('button',{name:'输入与输出'})).toHaveAttribute('aria-pressed','true'); expect(c.start).not.toHaveBeenCalled();
});
it('UX U4: an unmatched error identity stays explicit and offers no guessed step', async () => {
 const c=client(), failed=run('failed','failed'); failed.error={code:'UNKNOWN_STEP',stepId:'unmatched-real-id',message:'保留实际原因'}; c.get=vi.fn(async()=>failed);
 render(<MemoryRouter initialEntries={['/author/prompts?flowId=failed']}><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>); const alert=await screen.findByRole('alert',{name:'流程失败原因'}); expect(alert).toHaveTextContent('保留实际原因'); expect(alert).toHaveTextContent('unmatched-real-id'); expect(within(alert).queryByRole('button',{name:'查看失败步骤'})).not.toBeInTheDocument(); expect(c.step).not.toHaveBeenCalled();
});
