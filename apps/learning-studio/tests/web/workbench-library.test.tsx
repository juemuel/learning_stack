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
it('source records retain actual local creation time together with source, version and calls',async()=>{
 const c=lib(),startedAt='2026-10-12T04:05:06.000Z';c.records.mockResolvedValue({records:[{...row(),startedAt,source:{courseId:'source',title:'Source course',blueprintId:'v2'}}],nextCursor:null});
 render(<MemoryRouter><WorkbenchLibrary client={c} onSelectFlow={vi.fn()} onChooseCourse={vi.fn()}/></MemoryRouter>);await screen.findByRole('button',{name:/History one/});const paragraph=screen.getByText(/Source course.*v2.*3 次 AI/);expect(paragraph).toHaveTextContent(new Date(startedAt).toLocaleString('zh-CN'));expect(paragraph).not.toHaveTextContent('创建时间未知');
});
it.each([null,'not-a-timestamp'])('missing or invalid source creation time %s is explicit unknown',async(startedAt)=>{
 const c=lib();c.records.mockResolvedValue({records:[{...row(),startedAt,source:{courseId:'source',title:'Source course',blueprintId:'v2'}}],nextCursor:null});
 render(<MemoryRouter><WorkbenchLibrary client={c} onSelectFlow={vi.fn()} onChooseCourse={vi.fn()}/></MemoryRouter>);await screen.findByRole('button',{name:/History one/});expect(screen.getByText(/Source course.*v2.*3 次 AI/)).toHaveTextContent('创建时间未知');
});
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
 const c=lib(),choose=vi.fn(),select=vi.fn();const candidates:any={sources:vi.fn(async()=>[{courseId:'source',title:'Source course',available:true,reason:null,versions:[]}])};
 render(<MemoryRouter><WorkbenchLibrary client={c} candidateClient={candidates} selectedFlowId='one' onSelectFlow={select} onChooseCourse={choose}/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'正式课程'}));await screen.findByRole('link',{name:'Source course'});fireEvent.click(screen.getByRole('button',{name:'以此课程创作'}));expect(choose).toHaveBeenCalledWith('source');expect(select).not.toHaveBeenCalled();await screen.findByText('没有本工作台的发布来源记录');
});
it('unavailable legacy course is viewable but cannot be used as a creation source',async()=>{
 const c=lib(),choose=vi.fn();const candidates:any={sources:vi.fn(async()=>[{courseId:'legacy',title:'Legacy course',available:false,reason:'No approved contract',versions:[]}])};
 render(<MemoryRouter><WorkbenchLibrary client={c} candidateClient={candidates} onSelectFlow={vi.fn()} onChooseCourse={choose}/></MemoryRouter>);
 fireEvent.click(screen.getByRole('button',{name:'正式课程'}));expect(await screen.findByRole('link',{name:'Legacy course'})).toHaveAttribute('href','/learn/courses/legacy');const button=screen.getByRole('button',{name:'以此课程创作'});expect(button).toBeDisabled();fireEvent.click(button);expect(choose).not.toHaveBeenCalled();expect(screen.getByText(/仅可查看，暂不可承接.*No approved contract/)).toBeInTheDocument();await screen.findByText('没有本工作台的发布来源记录');expect(screen.queryByText(/可用于新创作|暂无本工作台执行记录/)).not.toBeInTheDocument();
});
it('source course with no published origin searches related records on server and paginates without changing working or selection',async()=>{
 const c=lib(),choose=vi.fn(),select=vi.fn(),source={courseId:'chinese-metaphysics',title:'Chinese source',available:true,reason:null,versions:[]};
 c.records.mockImplementation(async(input:any)=>input?.query===source.courseId?{records:[{...row(input.cursor?'related-two':'related-one'),source:{courseId:source.courseId,title:source.title,blueprintId:'v1'}}],nextCursor:input.cursor?null:'related-next'}:{records:[row()],nextCursor:null});
 const candidates:any={sources:vi.fn(async()=>[source]),freeze:vi.fn()};render(<MemoryRouter><WorkbenchLibrary client={c} candidateClient={candidates} selectedFlowId='one' onSelectFlow={select} onChooseCourse={choose}/></MemoryRouter>);
 await screen.findByRole('button',{name:/History one/});fireEvent.change(screen.getByLabelText('记录状态'),{target:{value:'failed'}});fireEvent.click(screen.getByRole('button',{name:'正式课程'}));await screen.findByRole('link',{name:'Chinese source'});await screen.findByText('没有本工作台的发布来源记录');fireEvent.click(screen.getByRole('button',{name:'查看相关创作记录'}));
 expect(screen.getByLabelText('搜索记录')).toHaveValue(source.courseId);expect(screen.getByLabelText('记录状态')).toHaveValue('');await screen.findByRole('button',{name:/History related-one/});expect(c.records).toHaveBeenCalledWith({limit:30,archive:'all',query:source.courseId},expect.anything());fireEvent.click(screen.getByRole('button',{name:'加载更多记录'}));await screen.findByRole('button',{name:/History related-two/});expect(c.records).toHaveBeenLastCalledWith({limit:30,archive:'all',query:source.courseId,cursor:'related-next'},expect.anything());expect(choose).not.toHaveBeenCalled();expect(select).not.toHaveBeenCalled();expect(candidates.freeze).not.toHaveBeenCalled();
});
it('formal return is derived from trusted origin and rejects stale course response',async()=>{
 const c=lib();c.origin=vi.fn(async(id:string)=>({origin:{courseId:id,flowId:'flow-source',title:'Actual origin'}}));const page=render(<MemoryRouter><WorkbenchCourseReturn courseId='course' client={c}/></MemoryRouter>);expect(await screen.findByRole('link',{name:'返回创作工作台'})).toHaveAttribute('href','/author/prompts?flowId=flow-source');page.unmount();c.origin=vi.fn(async()=>({origin:null}));render(<MemoryRouter><WorkbenchCourseReturn courseId='unrelated' client={c}/></MemoryRouter>);await waitFor(()=>expect(c.origin).toHaveBeenCalled());expect(screen.queryByRole('link',{name:'返回创作工作台'})).not.toBeInTheDocument();
});
