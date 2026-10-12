// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act,cleanup,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {PromptFlowRunPanel} from '../../src/web/components/PromptFlowRunPanel.js';
import {client,promptBundle,run} from './flow-test-fixtures.js';
afterEach(cleanup);
it.each([['succeeded','已完成'],['failed','失败'],['interrupted','已中断']] as const)('selected GET reaching %s refreshes record and publication summaries once without POST',async(terminal,label)=>{
 const c=client();let status:'running'|'succeeded'|'failed'|'interrupted'='running';
 c.get=vi.fn(async(id:string)=>{if(vi.mocked(c.get).mock.calls.length>=3)status=terminal;return {...run(id,status),revision:status==='running'?2:3};});
 const record=()=>({flowId:'active',title:'Active lesson',status,startedAt:null,flowKind:'adaptive-activity' as const,startNodeId:'course-contract' as const,actualAICalls:status==='running'?1:3,source:null,publications:[],issue:null});
 const library={records:vi.fn(async()=>({records:[record()],nextCursor:null})),origin:vi.fn(async()=>({origin:null})),publications:vi.fn(async()=>({publications:[],issues:[]}))};
 render(<MemoryRouter initialEntries={['/author/prompts?flowId=active']}><PromptFlowRunPanel promptBundle={promptBundle} client={c} libraryClient={library}/></MemoryRouter>);
 await screen.findByRole('button',{name:/Active lesson\s*执行中/});await waitFor(()=>expect(c.get).toHaveBeenCalledTimes(2),{timeout:1800});
 expect(library.records).toHaveBeenCalledTimes(1);expect(library.publications).toHaveBeenCalledTimes(1);
 await screen.findByRole('button',{name:new RegExp('Active lesson\\s*'+label)},{timeout:1800});expect(library.records).toHaveBeenCalledTimes(2);await waitFor(()=>expect(library.publications).toHaveBeenCalledTimes(2));
 const calls=vi.mocked(c.get).mock.calls.length;await act(async()=>{await new Promise(resolve=>setTimeout(resolve,1100));});expect(c.get).toHaveBeenCalledTimes(calls);expect(library.records).toHaveBeenCalledTimes(2);expect(library.publications).toHaveBeenCalledTimes(2);expect(c.start).not.toHaveBeenCalled();expect(c.preview).not.toHaveBeenCalled();
});
