// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PromptWorkbenchPage } from '../../src/web/pages/PromptWorkbenchPage.js';
import { PROMPT_NODE_IDS, type PromptWorkspace, type PromptTrial } from '../../src/shared/prompt-contracts.js';
import type { PromptClient } from '../../src/web/api/prompt-client.js';
import { PromptFlowStepDetails } from '../../src/web/components/PromptFlowStepDetails.js';
import { PromptReadableValue } from '../../src/web/components/PromptReadableValue.js';
import { client as flowClient, run, detail } from './flow-test-fixtures.js';
const bundle = {schemaVersion:1 as const, baseProfile:'accepted' as const, texts:{guide:'original',protect:'protected'}};
const revision = {revisionId:'r1',bundleHash:'hash1',bundle};
const workspace: PromptWorkspace = {nodes:PROMPT_NODE_IDS.map(id=>({id,title:id,purpose:'node purpose',condition:'fixed condition',inputSources:['preceding real input'],outputDescription:'structured output',retryDescription:'fixed retry',exampleContext:{seed:'labelled example'}})),edges:[],parts:[{key:'guide',title:'教学指导',editable:true,nodeIds:[...PROMPT_NODE_IDS],variables:[]},{key:'protect',title:'保护',editable:false,nodeIds:[...PROMPT_NODE_IDS],variables:[]}],defaults:revision,active:revision,draft:null,history:[],provider:{configured:true,model:'recording'}};
const result: PromptTrial = {trialId:'t1',nodeId:'course-contract',bundleHash:'hash1',requestHash:'request1',model:'recording',contextSource:'example',status:'succeeded',startedAt:null,finishedAt:null,durationMilliseconds:1,rawResponse:'first actual result',responseHash:'response1',parsedOutput:{text:'first'},validation:{status:'shape-passed',issues:[]},error:null};
function client(): PromptClient {return {workspace:vi.fn(async()=>structuredClone(workspace)),saveDraft:vi.fn(),activate:vi.fn(),restore:vi.fn(),preview:vi.fn(async input=>({nodeId:input.nodeId,bundleHash:'hash1',request:{system:'actual system',user:'actual user'},contextSource:'example' as const,warnings:[]})),startTrial:vi.fn(async()=>result),getTrial:vi.fn(async()=>result)};}
function mount(c=client(), f=flowClient(), path='/author/prompts') {return {c,f,...render(<MemoryRouter initialEntries={[path]}><PromptWorkbenchPage client={c} flowClient={f}/></MemoryRouter>)};}
async function useExampleFlowInput() {
  const source = await screen.findByLabelText('流程输入来源');
  if ((source as HTMLSelectElement).value === 'simple') fireEvent.change(source, { target: { value: 'example' } });
}
afterEach(cleanup);
it('one business canvas opens labelled unexecuted I/O and edits the same working bundle in its sidebar', async()=>{
 const {c,f}=mount(); fireEvent.click(await screen.findByRole('button',{name:'课程设计'}));
 expect(screen.queryByRole('region',{name:'AI 提示词无限画布'})).not.toBeInTheDocument();
 expect(screen.getByText(/示例说明.*不是本次执行产物/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'提示词'})); fireEvent.change(screen.getByLabelText('教学指导'),{target:{value:'new guidance'}});
 fireEvent.click(screen.getByRole('button',{name:'教学编辑'})); fireEvent.click(screen.getByRole('button',{name:'提示词'})); expect(screen.getByLabelText('教学指导')).toHaveValue('new guidance');
 expect(c.startTrial).not.toHaveBeenCalled(); expect(f.start).not.toHaveBeenCalled();
});
it('finalization does not borrow prompts or offer a trial; all auxiliary nodes use the same sidebar', async()=>{
 const {c}=mount(); fireEvent.click(await screen.findByRole('button',{name:'活动定稿'})); fireEvent.click(screen.getByRole('button',{name:'提示词'})); expect(screen.getByText(/此阶段没有 AI 提示词/)).toBeInTheDocument(); expect(screen.queryByLabelText('教学指导')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'测试效果'})); expect(screen.queryByRole('button',{name:/真实试跑当前节点/})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'编辑下次输入'}));fireEvent.click(screen.getByText('辅助提示词节点')); fireEvent.click(screen.getByRole('button',{name:'answer-judge'})); expect(screen.getByLabelText('教学指导')).toBeInTheDocument();
 expect(screen.getAllByRole('complementary',{name:'流程步骤侧栏'})).toHaveLength(1); fireEvent.click(screen.getByRole('button',{name:'关闭流程步骤详情'})); expect(screen.getByRole('button',{name:'answer-judge'})).toHaveFocus(); expect(c.startTrial).not.toHaveBeenCalled();
});
it('per-node comparison freezes the prior terminal result only when starting the next explicit test',async()=>{
 const c=client(); c.startTrial=vi.fn().mockResolvedValueOnce(result).mockResolvedValueOnce({...result,trialId:'t2',rawResponse:'second actual result',bundleHash:'changed'}); c.getTrial=vi.fn(async id=>({...result,trialId:id,rawResponse:id==='t1'?'first actual result':'second actual result',bundleHash:id==='t1'?'hash1':'changed'})); mount(c);
 fireEvent.click(await screen.findByRole('button',{name:'课程设计'})); fireEvent.click(screen.getByRole('button',{name:'测试效果'})); fireEvent.click(screen.getByRole('button',{name:/真实试跑当前节点/})); await screen.findByText('first actual result'); expect(screen.getByText(/暂无上次试跑/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/真实试跑当前节点/})); await screen.findByText('second actual result'); expect(within(screen.getByRole('region',{name:'上次试跑'})).getByText('first actual result')).toBeInTheDocument(); expect(screen.getByText(/输入可能不同/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'教学编辑'})); fireEvent.click(screen.getByRole('button',{name:'测试效果'})); expect(screen.queryByText('first actual result')).not.toBeInTheDocument(); expect(screen.queryByText('second actual result')).not.toBeInTheDocument(); expect(c.startTrial).toHaveBeenCalledTimes(2);
});
it('both restored identities read GET regardless of legacy mode and late trial polls cannot steal failed internal selection',async()=>{
 const c=client(), f=flowClient(), failed=run('owned','failed'); failed.steps[15]!.status='failed'; failed.steps[15]!.artifactAvailable=false; failed.error={code:'BAD',message:'decode failed',stepId:failed.steps[15]!.stepId}; f.get=vi.fn(async()=>failed); f.step=vi.fn(async()=>({...detail('owned',15),input:{raw:'actual broken raw'},output:null,outputHash:null})); let resolve!:(value:PromptTrial)=>void; c.getTrial=vi.fn(()=>new Promise<PromptTrial>(r=>resolve=r)); mount(c,f,'/author/prompts?mode=flow&flowId=owned&trialId=t1');
 fireEvent.click(await screen.findByRole('button',{name:'活动起草'})); await within(await screen.findByRole('region',{name:'本次实际输入'})).findByText('actual broken raw'); await act(async()=>resolve(result)); expect(within(screen.getByRole('region',{name:'本次实际输入'})).getByText('actual broken raw')).toBeInTheDocument(); expect(f.get).toHaveBeenCalled(); expect(c.getTrial).toHaveBeenCalledWith('t1'); expect(f.start).not.toHaveBeenCalled(); expect(c.startTrial).not.toHaveBeenCalled();
});
it('a preview resolving after source edits is discarded without replacing the new custom input',async()=>{
 const c=client(); let resolve!:(value:Awaited<ReturnType<PromptClient['preview']>>)=>void; c.preview=vi.fn(()=>new Promise<Awaited<ReturnType<PromptClient['preview']>>>(r=>resolve=r)); mount(c);
 fireEvent.click(await screen.findByRole('button',{name:'课程设计'})); fireEvent.click(screen.getByRole('button',{name:'测试效果'})); fireEvent.click(screen.getByRole('button',{name:'预览实际请求'})); fireEvent.click(screen.getByLabelText('使用自定义 JSON 上下文')); fireEvent.change(screen.getByLabelText('自定义上下文'),{target:{value:'{"new":"input"}'}});
 await act(async()=>resolve({nodeId:'course-contract',bundleHash:'old',request:{system:'stale source system',user:'stale source user'},contextSource:'example',warnings:[]})); expect(screen.queryByText('stale source system')).not.toBeInTheDocument(); expect(screen.getByLabelText('自定义上下文')).toHaveValue('{"new":"input"}'); expect(c.startTrial).not.toHaveBeenCalled();
});
it('persisted partial input is readable before output while raw hashes and request stay in advanced details',async()=>{
 const f=flowClient(), d=detail('partial',0); d.record.status='running'; d.record.artifactAvailable=false; d.output=null; d.outputHash=null; d.input={goal:'Actual partial teaching goal'}; d.request={system:'frozen system',user:'frozen user'}; f.step=vi.fn(async()=>d);
 render(<PromptFlowStepDetails client={f} flowId='partial' step={d.record}/>); const input=await screen.findByRole('region',{name:'本次实际输入'}); expect(within(input).getByText('Actual partial teaching goal')).toBeVisible(); expect(screen.getByText(/尚无已完成输出/)).toBeInTheDocument(); expect(screen.getByText('高级执行详情')).toBeInTheDocument(); expect(screen.queryByText(/示例说明/)).not.toBeInTheDocument();
});
it('a successful AI raw-string output gets a derived reading preview without replacing the original raw',async()=>{
 const f=flowClient(), d=detail('success',0); const raw='{"competencyGoal":"Actual readable goal","references":[]}'; d.output=raw; d.raw=raw; f.step=vi.fn(async()=>d); render(<PromptFlowStepDetails client={f} flowId='success' step={d.record}/>);
 const output=await screen.findByRole('region',{name:'本次实际输出'}); expect(within(output).getByText('Actual readable goal')).toBeVisible(); expect(within(output).getByText(/派生预览/)).toBeVisible(); fireEvent.click(screen.getByText('高级执行详情')); fireEvent.click(screen.getByText('AI 原始响应（原文）')); expect(screen.getByText(raw)).toBeVisible();
});
it('a late flow POST cannot close a different business node selected during submission',async()=>{
 const f=flowClient(); let resolve!:(value:ReturnType<typeof run>)=>void; f.start=vi.fn(()=>new Promise<ReturnType<typeof run>>(r=>resolve=r)); mount(client(),f); await useExampleFlowInput(); fireEvent.click(await screen.findByRole('button',{name:'运行流程试跑'})); fireEvent.click(screen.getByRole('button',{name:'教学编辑'})); fireEvent.click(screen.getByRole('button',{name:'提示词'})); await act(async()=>resolve(run('late-flow'))); expect(screen.getByRole('button',{name:'教学编辑'})).toHaveAttribute('aria-pressed','true'); expect(screen.getByLabelText('教学指导')).toBeInTheDocument(); expect(f.start).toHaveBeenCalledTimes(1);
});
it('an auxiliary restored trial returns close focus to a visible advanced opener',async()=>{
 const c=client(); c.getTrial=vi.fn(async()=>({...result,nodeId:'answer-judge' as const})); mount(c,flowClient(),'/author/prompts?trialId=t1'); await screen.findByText(result.rawResponse!); expect(screen.getByRole('button',{name:'answer-judge'}).closest('details')).toHaveAttribute('open'); fireEvent.click(screen.getByRole('button',{name:'关闭流程步骤详情'})); expect(screen.getByRole('button',{name:'answer-judge'})).toHaveFocus(); expect(c.startTrial).not.toHaveBeenCalled();
});
it('independent trial marks only its business card without changing real flow status or edges',async()=>{
 const c=client(); let resolve!:(value:PromptTrial)=>void; c.startTrial=vi.fn(()=>new Promise<PromptTrial>(r=>resolve=r)); mount(c,flowClient(),'/author/prompts?flowId=owned'); const card=await screen.findByRole('button',{name:'课程设计'}); fireEvent.click(card); fireEvent.click(screen.getByRole('button',{name:'测试效果'})); fireEvent.click(screen.getByRole('button',{name:/真实试跑当前节点/})); expect(card).toHaveAttribute('data-independent-trial-phase','submitting'); expect(within(card).getByText(/独立试跑.*正在提交/)).toBeVisible(); expect(card).toHaveAttribute('data-step-status','succeeded'); expect(screen.getByRole('button',{name:'教学编辑'})).not.toHaveAttribute('data-independent-trial-phase'); await act(async()=>resolve(result));
});
it('readable structured activity preview includes nested teaching content without replacing full JSON',()=>{
 render(<PromptReadableValue value={{activity:{title:'Readable activity title',goal:'Actual teaching objective',pages:[{body:'kept in complete JSON'}]}}}/>); expect(screen.getByText(/Readable activity title/)).toBeInTheDocument(); expect(screen.getByText(/Actual teaching objective/)).toBeInTheDocument();
});

it('request layout alone marks dirty, saves and freezes the new flow without changing existing runs',async()=>{
 const c=client(),f=flowClient();c.saveDraft=vi.fn(async input=>({...structuredClone(workspace),draft:{...revision,revisionId:'compact',bundle:input.bundle}}));mount(c,f);
 const select=await screen.findByLabelText('创作请求结构');expect(screen.getByRole('button',{name:'保存草稿'})).toBeDisabled();
 fireEvent.change(select,{target:{value:'compact-v1'}});expect(screen.getByRole('button',{name:'保存草稿'})).toBeEnabled();fireEvent.click(screen.getByRole('button',{name:'保存草稿'}));
 await act(async()=>{});expect(c.saveDraft).toHaveBeenCalledWith(expect.objectContaining({bundle:expect.objectContaining({requestLayout:'compact-v1'})}));
 await useExampleFlowInput();fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'}));await act(async()=>{});expect(f.start).toHaveBeenCalledWith(expect.objectContaining({promptBundle:expect.objectContaining({requestLayout:'compact-v1'})}));
 const frozen=vi.mocked(f.start).mock.calls[0]![0].promptBundle;fireEvent.change(screen.getByLabelText('创作请求结构'),{target:{value:'legacy'}});expect(frozen.requestLayout).toBe('compact-v1');
 fireEvent.click(screen.getByRole('button',{name:'保存草稿'}));await act(async()=>{});expect(vi.mocked(c.saveDraft).mock.calls[1]![0].bundle).not.toHaveProperty('requestLayout');
});
