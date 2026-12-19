// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {WorkbenchLibrary} from '../../src/web/components/WorkbenchLibrary.js';
import {WorkbenchCourseReturn} from '../../src/web/components/WorkbenchCourseReturn.js';
afterEach(cleanup);
const row=(flowId='one'):any=>({flowId,title:'History '+flowId,status:'succeeded',startedAt:null,flowKind:'adaptive-activity',startNodeId:'course-contract',actualAICalls:3,source:null,publications:[],issue:null});
const lib=()=>({records:vi.fn(async()=>({records:[row()],nextCursor:'next'})),origin:vi.fn(async()=>({origin:null})),publications:vi.fn(async()=>({publications:[],issues:[]}))});
it('records paginate, select history read-only and preserve damaged record explanation',async()=>{
 const c=lib(),select=vi.fn();c.records.mockResolvedValueOnce({records:[row(),{...row('broken'),status:'unavailable',issue:'Damaged'}],nextCursor:'next'}).mockResolvedValueOnce({records:[row('two')],nextCursor:null});
 render(<MemoryRouter><WorkbenchLibrary client={c} onSelectFlow={select} onChooseCourse={vi.fn()}/></MemoryRouter>);fireEvent.click(await screen.findByRole('button',{name:/History one/}));expect(select).toHaveBeenCalledWith('one');expect(screen.getByText('Damaged')).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'加载更多记录'}));await screen.findByRole('button',{name:/History two/});expect(c.records.mock.calls[1]?.[0]).toMatchObject({cursor:'next'});
});
it('formal return is derived from trusted origin and rejects stale course response',async()=>{
 const c=lib();c.origin=vi.fn(async(id:string)=>({origin:{courseId:id,flowId:'flow-source',title:'Actual origin'}}));const page=render(<MemoryRouter><WorkbenchCourseReturn courseId='course' client={c}/></MemoryRouter>);expect(await screen.findByRole('link',{name:'返回创作工作台'})).toHaveAttribute('href','/author/prompts?flowId=flow-source');page.unmount();c.origin=vi.fn(async()=>({origin:null}));render(<MemoryRouter><WorkbenchCourseReturn courseId='unrelated' client={c}/></MemoryRouter>);await waitFor(()=>expect(c.origin).toHaveBeenCalled());expect(screen.queryByRole('link',{name:'返回创作工作台'})).not.toBeInTheDocument();
});
