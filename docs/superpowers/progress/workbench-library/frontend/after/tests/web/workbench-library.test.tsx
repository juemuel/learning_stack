// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {WorkbenchLibrary} from '../../src/web/components/WorkbenchLibrary.js';
import {WorkbenchCourseReturn} from '../../src/web/components/WorkbenchCourseReturn.js';
import {WorkbenchPublications} from '../../src/web/components/WorkbenchPublications.js';
afterEach(cleanup);
const row=(flowId='one'):any=>({flowId,title:'History '+flowId,status:'succeeded',startedAt:null,flowKind:'adaptive-activity',startNodeId:'course-contract',actualAICalls:3,source:null,publications:[],issue:null});
const lib=():any=>({records:vi.fn(async()=>({records:[row()],nextCursor:'next'})),origin:vi.fn(async()=>({origin:null})),publications:vi.fn(async()=>({publications:[],issues:[]}))});
it('records paginate, select history read-only and preserve damaged record explanation',async()=>{
 const c=lib(),select=vi.fn();c.records.mockResolvedValueOnce({records:[row(),{...row('broken'),status:'unavailable',issue:'Damaged'}],nextCursor:'next'}).mockResolvedValueOnce({records:[row('two')],nextCursor:null});
 render(<MemoryRouter><WorkbenchLibrary client={c} onSelectFlow={select} onChooseCourse={vi.fn()}/></MemoryRouter>);fireEvent.click(await screen.findByRole('button',{name:/History one/}));expect(select).toHaveBeenCalledWith('one');expect(screen.getByText('Damaged')).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'加载更多记录'}));await screen.findByRole('button',{name:/History two/});expect(c.records.mock.calls[1]?.[0]).toMatchObject({cursor:'next'});
});
it('published links survive remount from GET while pending and missing links stay distinct',async()=>{
 const c=lib(),result={courseId:'formal',courseUrl:'/learn/courses/formal'};
 c.publications.mockResolvedValue({publications:[{flowId:'one',outputHash:'h',title:'Ready',createdAt:'1',state:'completed',availability:'available',result},{flowId:'one',outputHash:'h',title:'Pending',createdAt:'2',state:'pending',availability:'unknown',result:null},{flowId:'one',outputHash:'h',title:'Missing',createdAt:'3',state:'completed',availability:'missing',result}],issues:['Publication ledger issue']});
 const first=render(<MemoryRouter><WorkbenchPublications flowId='one' client={c}/></MemoryRouter>);expect(await screen.findByRole('link',{name:'进入正式课程 · Ready'})).toHaveAttribute('href','/learn/courses/formal');expect(screen.getByText(/Pending.*发布结果待确认/)).toBeInTheDocument();expect(screen.getByText(/Missing.*正式课程暂不存在/)).toBeInTheDocument();expect(screen.getByText('Publication ledger issue')).toBeInTheDocument();first.unmount();
 render(<MemoryRouter><WorkbenchPublications flowId='one' client={c}/></MemoryRouter>);await screen.findByRole('link',{name:'进入正式课程 · Ready'});expect(c.publications).toHaveBeenCalledTimes(2);expect(screen.queryByRole('link',{name:/Pending|Missing/})).not.toBeInTheDocument();
});
it('selecting a formal course sets next creation without replacing the viewed record',async()=>{
 const c=lib(),choose=vi.fn(),select=vi.fn();const candidates:any={sources:vi.fn(async()=>[{courseId:'source',title:'Source course',available:false,reason:'No approved contract',versions:[]}])};
 render(<MemoryRouter><WorkbenchLibrary client={c} candidateClient={candidates} selectedFlowId='one' onSelectFlow={select} onChooseCourse={choose}/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'正式课程'}));await screen.findByRole('link',{name:'Source course'});fireEvent.click(screen.getByRole('button',{name:'以此课程创作'}));expect(choose).toHaveBeenCalledWith('source');expect(select).not.toHaveBeenCalled();expect(screen.getByText('No approved contract')).toBeInTheDocument();await screen.findByText('可用于新创作，暂无本工作台执行记录');
});
it('formal return is derived from trusted origin and rejects stale course response',async()=>{
 const c=lib();c.origin=vi.fn(async(id:string)=>({origin:{courseId:id,flowId:'flow-source',title:'Actual origin'}}));const page=render(<MemoryRouter><WorkbenchCourseReturn courseId='course' client={c}/></MemoryRouter>);expect(await screen.findByRole('link',{name:'返回创作工作台'})).toHaveAttribute('href','/author/prompts?flowId=flow-source');page.unmount();c.origin=vi.fn(async()=>({origin:null}));render(<MemoryRouter><WorkbenchCourseReturn courseId='unrelated' client={c}/></MemoryRouter>);await waitFor(()=>expect(c.origin).toHaveBeenCalled());expect(screen.queryByRole('link',{name:'返回创作工作台'})).not.toBeInTheDocument();
});
