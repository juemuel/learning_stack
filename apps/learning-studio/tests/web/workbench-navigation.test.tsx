// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {PromptFlowRunPanel} from '../../src/web/components/PromptFlowRunPanel.js';
import {client,promptBundle,run} from './flow-test-fixtures.js';
afterEach(()=>{cleanup();vi.useRealTimers();});
const summary=(id:string):any=>({flowId:id,title:'History '+id,status:'succeeded',startedAt:null,flowKind:'adaptive-activity',startNodeId:'course-contract',actualAICalls:0,source:null,publications:[],issue:null});
const library=()=>({records:vi.fn(async()=>({records:[summary('old')],nextCursor:null})),publications:vi.fn(async()=>({publications:[],issues:[]})),origin:vi.fn()});
it('pending selected-history GET describes reading instead of saying no flow was run',async()=>{
 const c=client();let resolve!:(value:ReturnType<typeof run>)=>void;c.get=vi.fn(()=>new Promise<ReturnType<typeof run>>(r=>{resolve=r;}));
 render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={library() as any}/></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:/History old/}));await waitFor(()=>expect(c.get).toHaveBeenCalledWith('old',expect.anything()));
 expect(screen.getByText('记录：old')).toBeInTheDocument();expect(screen.getByText('正在读取所选记录…')).toBeInTheDocument();expect(screen.queryByText('尚未运行流程')).not.toBeInTheDocument();expect(c.start).not.toHaveBeenCalled();
 await act(async()=>resolve(run('old')));await screen.findByText('本次试跑完成');expect(screen.queryByText('正在读取所选记录…')).not.toBeInTheDocument();
});
it('input is an overlay and choosing history keeps the next brief',async()=>{
 const c=client();render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={library() as any}/></MemoryRouter>);fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'My next lesson'}});fireEvent.click(screen.getByRole('button',{name:/History old/}));await screen.findByText('正在查看');fireEvent.click(screen.getByRole('button',{name:'编辑下次输入'}));expect(screen.getByLabelText('你想学什么')).toHaveValue('My next lesson');expect(screen.getByRole('dialog',{name:'下次创作输入'})).toBeInTheDocument();
});
it('unknown submit retains exact body despite switching viewed history',async()=>{
 const c=client();c.start=vi.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce(run('new'));render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={library() as any}/></MemoryRouter>);fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'A brief'}});fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'}));await screen.findByText('lost');fireEvent.click(screen.getByRole('button',{name:/History old/}));await screen.findByText('正在查看');fireEvent.click(screen.getByRole('button',{name:'确认本次流程提交（同 key 原输入）'}));await waitFor(()=>expect(c.start).toHaveBeenCalledTimes(2));expect(vi.mocked(c.start).mock.calls[1]).toEqual(vi.mocked(c.start).mock.calls[0]);
});
it('a late start acknowledgement is retained while viewing history and background GET continues',async()=>{
 const c=client();let acknowledge!:(value:any)=>void;c.start=vi.fn(()=>new Promise<ReturnType<typeof run>>(resolve=>{acknowledge=resolve;}));
 c.get=vi.fn(async(id:string)=>run(id,id==='active'?'running':'succeeded'));
 render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={library() as any}/></MemoryRouter>);
 fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'Frozen future'}});fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'}));
 fireEvent.click(screen.getByRole('button',{name:/History old/}));await waitFor(()=>expect(c.get).toHaveBeenCalledWith('old',expect.anything()));
 await act(async()=>acknowledge(run('active','running')));expect(screen.getByText('记录：old')).toBeInTheDocument();
 await waitFor(()=>expect(vi.mocked(c.get).mock.calls.filter(call=>call[0]==='active').length).toBeGreaterThan(1),{timeout:2500});
 fireEvent.click(screen.getByRole('button',{name:'编辑下次输入'}));expect(screen.getByLabelText('你想学什么')).toHaveValue('Frozen future');
 fireEvent.click(screen.getByRole('button',{name:'返回本次运行记录'}));await screen.findByText('记录：active');expect(c.start).toHaveBeenCalledTimes(1);
});
it('late history GET cannot replace another selected record',async()=>{
 const c=client();let late!:(value:any)=>void;c.get=vi.fn((id:string)=>id==='old'?new Promise<ReturnType<typeof run>>(resolve=>{late=resolve;}):Promise.resolve(run(id)));
 const l=library();l.records=vi.fn(async()=>({records:[summary('old'),summary('second')],nextCursor:null}));
 render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={l as any}/></MemoryRouter>);
 fireEvent.click(await screen.findByRole('button',{name:/History old/}));await waitFor(()=>expect(c.get).toHaveBeenCalledWith('old',expect.anything()));
 fireEvent.click(screen.getByRole('button',{name:/History second/}));await screen.findByText('记录：second');await act(async()=>late(run('old')));expect(screen.getByText('记录：second')).toBeInTheDocument();expect(screen.queryByText('记录：old')).not.toBeInTheDocument();expect(c.start).not.toHaveBeenCalled();
});
