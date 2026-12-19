// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { CompletedVersionDetailsPage } from '../../src/web/pages/CompletedVersionDetailsPage.js';
import { VersionLearningPage } from '../../src/web/pages/VersionLearningPage.js';
const base = { courseId:'course', syllabusRevisionId:'syl', blueprint:{id:'v1',title:'五行入门',learningGoal:'建立符号理解',estimatedStudyTime:'30 分钟'}, completedAt:null,source:'metadata-only',activities:[],summary:null,legacyAssets:[] };
afterEach(() => {cleanup();vi.unstubAllGlobals();});
function mount(){return render(<MemoryRouter initialEntries={['/learn/courses/course/versions/v1/details']}><Routes><Route path='/learn/courses/:courseId/versions/:blueprintId/details' element={<CompletedVersionDetailsPage/>}/></Routes></MemoryRouter>);}
it('metadata-only completion uses GET and shows honest missing content without action controls',async()=>{const fetcher=vi.fn(async(_input: RequestInfo | URL)=>Response.json(base));vi.stubGlobal('fetch',fetcher);mount();await screen.findByRole('heading',{name:'v1 · 五行入门'});expect(screen.getByText('暂无保存的学习正文')).toBeInTheDocument();expect(screen.queryByRole('button')).not.toBeInTheDocument();expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0]?.[0]).toBe('/api/courses/course/versions/v1/details');});
it('renders saved generated body and summary without questions',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({...base,source:'adaptive-activity',summary:'真实总结',activities:[{id:'a',title:'符号学习',purpose:'识别',contentBlocks:[{type:'table',blockId:'b',headers:['符号','属性'],rows:[['甲','阳木']]}]}]})));mount();await screen.findByRole('table');expect(screen.getByText('阳木')).toBeInTheDocument();expect(screen.getByText('真实总结')).toBeInTheDocument();expect(screen.queryByRole('radio')).not.toBeInTheDocument();});
it('shows checkpoint evidence and correction facts with source and next-step links',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({...base,source:'adaptive-activity',activities:[
    {id:'a',title:'时间轴',purpose:'理解现金流',contentBlocks:[]}, {id:'b',title:'回忆',purpose:'回忆步骤',contentBlocks:[]}
  ],learningEvidence:{
    answeredCheckpoints:2,correctCheckpoints:1,correctedCheckpoints:1,needsPracticeCheckpoints:0,selfAssessedCheckpoints:1,
    items:[{activityId:'a',activityTitle:'时间轴',prompt:'现金流发生在何时？',attemptCount:2,result:'correct',corrected:true},
      {activityId:'b',activityTitle:'回忆',prompt:'说出关键步骤',attemptCount:1,result:'recalled',corrected:false}]
  }})));
  mount();
  expect(await screen.findByRole('heading',{name:'本章学习证据'})).toBeInTheDocument();
  expect(screen.getByText('订正后答对',{selector:'dt'}).nextElementSibling).toHaveTextContent('1');
  expect(screen.getByText(/1 个自评或回忆检查点/)).toBeInTheDocument();
  expect(screen.getByText('现金流发生在何时？')).toBeInTheDocument();
  expect(screen.getByRole('link',{name:'时间轴'})).toHaveAttribute('href','#completed-activity-a');
  expect(document.getElementById('completed-activity-a')).toHaveTextContent('理解现金流');
  expect(screen.getByRole('link',{name:'前往复习'})).toHaveAttribute('href','/review/courses/course');
});
it('does not certify mastery for old completions without saved attempts',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({...base,learningEvidence:null})));
  mount();
  expect(await screen.findByText(/未保存可核对的作答证据/)).toBeInTheDocument();
  expect(screen.queryByText('已作答检查点')).not.toBeInTheDocument();
});
it('legacy lesson stays sandboxed with separate summary link',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({...base,source:'legacy-html',legacyAssets:[{id:'lesson',kind:'lesson',label:'原学习页'},{id:'summary',kind:'summary',label:'原总结'}]})));const {container}=mount();await screen.findByTitle('原学习页');expect(container.querySelector('iframe')).toHaveAttribute('sandbox','');expect(container.querySelector('iframe')).toHaveAttribute('src','/api/courses/course/legacy/lesson');expect(screen.getByRole('link',{name:'原总结'})).toHaveAttribute('href','/learn/courses/course/legacy/summary');});
it('completed learning route redirects before predecessor lock without POST',async()=>{const fetcher=vi.fn(async()=>Response.json({courseId:'course',syllabusRevisionId:'syl',versions:[{blueprintId:'v0',completed:false},{blueprintId:'v1',completed:true}]}));vi.stubGlobal('fetch',fetcher);render(<MemoryRouter initialEntries={['/learn/courses/course/versions/v1']}><Routes><Route path='/learn/courses/:courseId/versions/:blueprintId' element={<VersionLearningPage/>}/><Route path='/learn/courses/:courseId/versions/:blueprintId/details' element={<p>只读详情到达</p>}/></Routes></MemoryRouter>);await screen.findByText('只读详情到达');await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));});
it('details load failure is controlled without starting generation',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({message:'版本尚未完成'},{status:409})));mount();expect(await screen.findByRole('alert')).toHaveTextContent('版本尚未完成');expect(screen.queryByRole('button')).not.toBeInTheDocument();});

it.each(['http-error', 'network-error', 'missing-version'])('learning status precheck %s fails closed without session or generation POST', async failure => {
  const calls: Array<{ url: string; method: string }> = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET' });
    if (failure === 'network-error') throw new Error('connection unavailable');
    if (failure === 'missing-version') return Response.json({ versions: [] });
    return Response.json({ message: 'status unavailable' }, { status: 503 });
  });
  render(<MemoryRouter initialEntries={['/learn/courses/course/versions/v1']}><Routes>
    <Route path='/learn/courses/:courseId/versions/:blueprintId' element={<VersionLearningPage />} />
  </Routes></MemoryRouter>);
  await screen.findByRole('alert');
  expect(calls).toEqual([{ url: '/api/courses/course/versions', method: 'GET' }]);
  expect(screen.queryByRole('button', { name: /生成|继续|提交|完成/ })).not.toBeInTheDocument();
});
