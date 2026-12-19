// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {PromptFlowRunPanel} from '../../src/web/components/PromptFlowRunPanel.js';
import {client,promptBundle,run} from './flow-test-fixtures.js';
import {WorkbenchCourseSourcePicker} from '../../src/web/components/WorkbenchCourseSourcePicker.js';
afterEach(cleanup);
function candidates(){return {sources:vi.fn(async()=>[{courseId:'course',title:'Source course',available:true,reason:null,versions:[{blueprintId:'v2',title:'Version 2'}]},{courseId:'legacy',title:'Old HTML',available:false,reason:'缺少已批准设计',versions:[]}]),freeze:vi.fn(async()=>({sourceRef:'source-ref',source:{courseId:'course',title:'Source course',blueprintId:'v2',excludedVersionIds:['v1']},startContext:{blueprint:{id:'v2'},learningDesign:{courseMode:'general'}},derivedOutline:{},course:{},brief:''})),candidate:vi.fn(),publish:vi.fn()};}
it('existing course input prepares trusted plan source and freezes a new run without JSON',async()=>{
 const c=client(),s=candidates();render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} candidateClient={s as any}/></MemoryRouter>);
 fireEvent.change(await screen.findByLabelText('创作来源'),{target:{value:'existing'}});await screen.findByRole('option',{name:'Source course'});fireEvent.change(screen.getByLabelText('来源课程'),{target:{value:'course'}});fireEvent.change(screen.getByLabelText('本次创作要求（可选）'),{target:{value:'多用生活场景'}});
 fireEvent.click(screen.getByRole('button',{name:'准备所选课程'}));await screen.findByText(/已冻结来源/);expect(s.freeze).toHaveBeenCalledWith({courseId:'course',blueprintId:'v2',brief:'多用生活场景'},expect.anything());
 fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'}));await waitFor(()=>expect(c.start).toHaveBeenCalled());const input=vi.mocked(c.start).mock.calls[0]![0];expect(input).toMatchObject({startNodeId:'activity-plan',sourceRef:'source-ref',startContext:{blueprint:{id:'v2'}},contextSource:'custom'});expect(input.transferBundle.steps['version-select'].safeOps).toEqual([{op:'select-version',selector:{kind:'id',value:'v2'}}]);
});
it('success has learning preview links; failed flow does not',async()=>{
 const c=client(),good=run('done','succeeded');const final=good.steps.find(s=>s.templateStepId==='activity-final-gate')!;final.status='succeeded';c.get=vi.fn(async()=>good);const page=render(<MemoryRouter initialEntries={['/author/prompts?flowId=done']}><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>);expect(await screen.findByRole('link',{name:'预览学习效果'})).toHaveAttribute('href','/author/prompts/flows/done/preview');page.unmount();c.get=vi.fn(async()=>run('failed','failed'));render(<MemoryRouter initialEntries={['/author/prompts?flowId=failed']}><PromptFlowRunPanel promptBundle={promptBundle} client={c}/></MemoryRouter>);await screen.findByText('流程失败');expect(screen.queryByRole('link',{name:'预览学习效果'})).not.toBeInTheDocument();
});
it('a late freeze response after source component unmount is cancelled and cannot prepare obsolete input',async()=>{
 const s=candidates(),prepared=vi.fn();let resolve!:(value:any)=>void;s.freeze.mockImplementation(()=>new Promise(r=>{resolve=r;}));const page=render(<WorkbenchCourseSourcePicker client={s as any} disabled={false} onPrepared={prepared}/>);await screen.findByRole('option',{name:'Source course'});fireEvent.change(screen.getByLabelText('来源课程'),{target:{value:'course'}});prepared.mockClear();fireEvent.click(screen.getByRole('button',{name:'准备所选课程'}));await waitFor(()=>expect(s.freeze).toHaveBeenCalled());const signal=vi.mocked(s.freeze).mock.calls[0] as unknown as [unknown,AbortSignal];page.unmount();expect(signal[1].aborted).toBe(true);await act(async()=>resolve({sourceRef:'late',source:{courseId:'course',blueprintId:'v2'}}));expect(prepared).not.toHaveBeenCalled();
});
