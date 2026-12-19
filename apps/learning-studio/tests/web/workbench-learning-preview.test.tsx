// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter,Route,Routes,useNavigate} from 'react-router-dom';
import {afterEach,expect,it,vi} from 'vitest';
import {WorkbenchLearningPreviewPage} from '../../src/web/pages/WorkbenchLearningPreviewPage.js';
import {StrictMode} from 'react';
import {ApiError} from '../../src/web/api/authoring-client.js';
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();window.sessionStorage.clear();});
it('course preview shows objectives for all planned activities without generating future lessons',async()=>{
 const c=mock();const sample=candidate();sample.plan.slots[0].goal='当前目标';sample.plan.slots[1].goal='未来独立目标';c.candidate.mockResolvedValue(sample);mount(c);
 await screen.findByText('Actual lesson');fireEvent.click(screen.getByRole('button',{name:'课程预览'}));
 expect(screen.getByText('当前目标')).toBeInTheDocument();expect(screen.getByText('未来独立目标')).toBeInTheDocument();expect(c.publish).not.toHaveBeenCalled();
});
function candidate(flowId='one'):any{return {flowId,outputHash:'hash-'+flowId,activityPayload:{activity:{id:'slot0',title:'Actual activity',purpose:'Understand',contentBlocks:[{blockId:'b',type:'prose',paragraphs:['Actual lesson']}],questionBindings:[{bindingId:'binding',questionId:'q',required:true,placement:'activity-end',order:0},{bindingId:'self-binding',questionId:'s',required:false,placement:'activity-end',order:1}],completionRule:{type:'required-questions-correct'}},questions:[{id:'q',type:'single-choice',prompt:'Choose',choices:[{id:'yes',text:'Correct option'},{id:'no',text:'Wrong option'}],correctChoiceId:'yes',feedback:{correct:'Actual correct feedback',incorrect:'Actual wrong feedback'},knowledgePointIds:[],reviewable:true},{id:'s',type:'self-check',prompt:'Reflect',rubric:['Check yourself'],feedback:{correct:'Do not claim mastery',incorrect:'Review'},knowledgePointIds:[],reviewable:true}],coveredGoals:['Understand'],teachingSummary:'Actual summary'},context:{blueprint:{id:'v1',title:'Version 1'}},plan:{slots:[{slotId:'slot0',title:'Actual activity'},{slotId:'slot1',title:'Later activity'}]},source:null,course:{contractDraft:{contract:{competencyGoal:'Actual design goal'}},outline:{title:'Real course',description:'Goal',versionBlueprints:[{id:'v1',title:'Version 1',learningGoal:'Goal'},{id:'v2',title:'Version 2',learningGoal:'Later goal'}]}},publication:{eligible:true,reasons:[]},validation:{structural:'passed',deterministic:'passed',semantic:'not-run'}};}
function mock(){return {candidate:vi.fn(async(id:string)=>candidate(id)),publish:vi.fn(async()=>({courseUrl:'/learn/courses/new',courseId:'new',syllabusRevisionId:'syl-new',blueprintId:'v1',runId:'run-new',activitySnapshotId:'act-new'})),sources:vi.fn(),freeze:vi.fn()};}
function mount(c:any){function Switch(){const nav=useNavigate();return <button onClick={()=>nav('/author/prompts/flows/two/preview')}>Switch flow</button>;}return render(<MemoryRouter initialEntries={['/author/prompts/flows/one/preview']}><Switch/><Routes><Route path='/author/prompts/flows/:flowId/preview' element={<WorkbenchLearningPreviewPage client={c} libraryClient={{records:vi.fn(),origin:vi.fn(),publications:vi.fn(async()=>({publications:[],issues:[]}))}}/>}/></Routes></MemoryRouter>);}
it('preview uses actual teaching, local answers and truthful self checks without formal mutations',async()=>{
 const fetch=vi.fn();vi.stubGlobal('fetch',fetch);const c=mock();mount(c);await screen.findByText('Actual lesson');
 fireEvent.click(screen.getByRole('radio',{name:'Wrong option'}));fireEvent.click(screen.getByRole('button',{name:'提交答案'}));expect(screen.getByText(/Actual wrong feedback/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('radio',{name:'Correct option'}));fireEvent.click(screen.getByRole('button',{name:'提交答案'}));expect(screen.getByText(/Actual correct feedback/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'自评完成'}));expect(screen.getByText(/本人自评/)).toBeInTheDocument();expect(screen.queryByText('Do not claim mastery')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'重置试答'}));expect(screen.queryByText(/Actual correct feedback/)).not.toBeInTheDocument();expect(fetch).not.toHaveBeenCalled();expect(c.publish).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'课程预览'}));expect(screen.getByText(/Later activity.*尚未生成/)).toBeInTheDocument();expect(screen.getByText('Actual design goal')).toBeInTheDocument();
});
it('switching flow discards old answers and failed eligibility explains publishing refusal',async()=>{
 const c=mock();c.candidate.mockImplementation(async(id:string)=>({...candidate(id),publication:{eligible:false,reasons:['缺少真实课程来源']}}));mount(c);await screen.findByText('Actual lesson');
 fireEvent.click(screen.getByRole('radio',{name:'Correct option'}));fireEvent.click(screen.getByRole('button',{name:'提交答案'}));fireEvent.click(screen.getByRole('button',{name:'Switch flow'}));await waitFor(()=>expect(c.candidate).toHaveBeenCalledWith('two',expect.anything()));
 await waitFor(()=>expect(screen.queryByText(/Actual correct feedback/)).not.toBeInTheDocument());expect(screen.getByText('缺少真实课程来源')).toBeInTheDocument();expect(screen.getByRole('button',{name:'发布为新课程'})).toBeDisabled();
});
it('publishes only after confirmation; uncertain retry keeps exact key and body',async()=>{
 const c=mock();c.publish.mockRejectedValueOnce(new Error('connection lost'));mount(c);await screen.findByText('Actual lesson');
 fireEvent.click(screen.getByRole('button',{name:'发布为新课程'}));expect(c.publish).not.toHaveBeenCalled();fireEvent.change(screen.getByLabelText('新课程标题'),{target:{value:'My acceptance course'}});fireEvent.click(screen.getByRole('button',{name:'确认发布为新课程'}));await screen.findByText(/connection lost/);
 expect(screen.getByLabelText('新课程标题')).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'确认本次发布结果（同一请求）'}));await screen.findByRole('link',{name:'进入正式课程'});expect(c.publish.mock.calls[1]).toEqual(c.publish.mock.calls[0]);
});
it('StrictMode effect replay still presents a successful publish result',async()=>{
 const c=mock();render(<StrictMode><MemoryRouter initialEntries={['/author/prompts/flows/one/preview']}><Routes><Route path='/author/prompts/flows/:flowId/preview' element={<WorkbenchLearningPreviewPage client={c} libraryClient={{records:vi.fn(),origin:vi.fn(),publications:vi.fn(async()=>({publications:[],issues:[]}))}}/>}/></Routes></MemoryRouter></StrictMode>);await screen.findByText('Actual lesson');fireEvent.click(screen.getByRole('button',{name:'发布为新课程'}));fireEvent.click(screen.getByRole('button',{name:'确认发布为新课程'}));await screen.findByRole('link',{name:'进入正式课程'});expect(c.publish).toHaveBeenCalledTimes(1);
});
it('unknown publish survives page remount with the same key/body and clears after success',async()=>{
 const c=mock();c.publish.mockRejectedValueOnce(new Error('connection lost'));const page=mount(c);await screen.findByText('Actual lesson');fireEvent.click(screen.getByRole('button',{name:'发布为新课程'}));fireEvent.change(screen.getByLabelText('新课程标题'),{target:{value:'Frozen title'}});fireEvent.click(screen.getByRole('button',{name:'确认发布为新课程'}));await screen.findByText('connection lost');const first=c.publish.mock.calls[0];expect(window.sessionStorage.length).toBe(1);page.unmount();mount(c);await screen.findByRole('button',{name:'确认本次发布结果（同一请求）'});expect(screen.getByLabelText('新课程标题')).toHaveValue('Frozen title');fireEvent.click(screen.getByRole('button',{name:'确认本次发布结果（同一请求）'}));await screen.findByRole('link',{name:'进入正式课程'});expect(c.publish.mock.calls[1]).toEqual(first);expect(window.sessionStorage.length).toBe(0);
});
it('GET and local preview do not persist anything; definitive rejection clears pending publish',async()=>{
 const storage=vi.spyOn(Storage.prototype,'setItem');const c=mock();c.publish.mockRejectedValueOnce(new ApiError(409,'HASH_CHANGED','Output changed'));mount(c);await screen.findByText('Actual lesson');fireEvent.click(screen.getByRole('radio',{name:'Correct option'}));fireEvent.click(screen.getByRole('button',{name:'提交答案'}));expect(storage).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'发布为新课程'}));fireEvent.click(screen.getByRole('button',{name:'确认发布为新课程'}));await screen.findByText('Output changed');expect(window.sessionStorage.length).toBe(0);expect(screen.getByLabelText('新课程标题')).toBeEnabled();
});
it('mismatched stored hash or flow identity cannot be reused',async()=>{
 window.sessionStorage.setItem('workbench-publish-intent:one:hash-one',JSON.stringify({flowId:'other',body:{clientRequestId:'old',expectedOutputHash:'hash-other',title:'Wrong intent'}}));const c=mock();mount(c);await screen.findByText('Actual lesson');expect(screen.queryByRole('button',{name:'确认本次发布结果（同一请求）'})).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'发布为新课程'}));expect(screen.getByLabelText('新课程标题')).not.toHaveValue('Wrong intent');
});
