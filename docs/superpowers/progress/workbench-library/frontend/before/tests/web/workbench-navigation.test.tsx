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
it('input is an overlay and choosing history keeps the next brief',async()=>{
 const c=client();render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={library() as any}/></MemoryRouter>);fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'My next lesson'}});fireEvent.click(screen.getByRole('button',{name:/History old/}));await screen.findByText('正在查看');fireEvent.click(screen.getByRole('button',{name:'编辑下次输入'}));expect(screen.getByLabelText('你想学什么')).toHaveValue('My next lesson');expect(screen.getByRole('dialog',{name:'下次创作输入'})).toBeInTheDocument();
});
it('unknown submit retains exact body despite switching viewed history',async()=>{
 const c=client();c.start=vi.fn().mockRejectedValueOnce(new Error('lost')).mockResolvedValueOnce(run('new'));render(<MemoryRouter><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={library() as any}/></MemoryRouter>);fireEvent.change(await screen.findByLabelText('你想学什么'),{target:{value:'A brief'}});fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'}));await screen.findByText('lost');fireEvent.click(screen.getByRole('button',{name:/History old/}));await screen.findByText('正在查看');fireEvent.click(screen.getByRole('button',{name:'确认本次流程提交（同 key 原输入）'}));await waitFor(()=>expect(c.start).toHaveBeenCalledTimes(2));expect(c.start.mock.calls[1]).toEqual(c.start.mock.calls[0]);
});
