import {useEffect,useRef,useState} from 'react';
import type {FrozenWorkbenchSource,WorkbenchCourseSource} from '../../shared/workbench-candidate-contracts.js';
import type {WorkbenchCandidateClient} from '../api/workbench-candidate-client.js';
export function WorkbenchCourseSourcePicker({client,disabled,onPrepared,initialCourseId}:{client:WorkbenchCandidateClient;disabled:boolean;onPrepared:(source:FrozenWorkbenchSource|null)=>void;initialCourseId?:string}){
 const [courses,setCourses]=useState<WorkbenchCourseSource[]|null>(null),[courseId,setCourseId]=useState(''),[versionId,setVersionId]=useState(''),[brief,setBrief]=useState('');
 const [error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false),[reload,setReload]=useState(0),[prepared,setPrepared]=useState<FrozenWorkbenchSource|null>(null);
 const generation=useRef(0),mounted=useRef(true),freezeController=useRef<AbortController|null>(null),callback=useRef(onPrepared);callback.current=onPrepared;
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;freezeController.current?.abort();};},[]);
 useEffect(()=>{let cancelled=false;const controller=new AbortController();setError(null);setCourses(null);void client.sources(controller.signal).then(value=>{if(!cancelled)setCourses(value);}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:'来源课程读取失败');});return()=>{cancelled=true;controller.abort();};},[client,reload]);
 useEffect(()=>{if(!initialCourseId||!courses)return;generation.current++;freezeController.current?.abort();setPrepared(null);callback.current(null);setCourseId(initialCourseId);setVersionId(courses.find(c=>c.courseId===initialCourseId)?.versions[0]?.blueprintId??'');},[initialCourseId,courses]);
 const selected=courses?.find(c=>c.courseId===courseId);
 const invalidate=()=>{generation.current++;freezeController.current?.abort();setPrepared(null);callback.current(null);};
 const prepare=async()=>{if(disabled||busy||!selected?.available||!versionId)return;const token=++generation.current,controller=new AbortController();freezeController.current=controller;setBusy(true);setError(null);try{const frozen=await client.freeze({courseId,blueprintId:versionId,...(brief.trim()?{brief:brief.trim()}:{})},controller.signal);if(mounted.current&&token===generation.current){if(frozen.source.courseId!==courseId||frozen.source.blueprintId!==versionId)throw Error('课程来源身份不匹配');setPrepared(frozen);callback.current(frozen);}}catch(e){if(mounted.current&&token===generation.current)setError(e instanceof Error?e.message:'无法冻结来源');}finally{if(mounted.current)setBusy(false);if(freezeController.current===controller)freezeController.current=null;}};
 return <section className='flow-user-entry workbench-course-source' aria-label='已有课程创作来源'><h3>选择课程与起始版本</h3><p className='muted'>使用已批准设计与大纲创作派生课程，源课程和学习进度保持独立。</p>
 {!courses&&!error&&<p role='status'>正在读取来源课程…</p>}{error&&<div role='alert'><p>{error}</p><button className='button secondary' disabled={disabled||busy} onClick={()=>setReload(v=>v+1)}>重读课程来源</button></div>}
 {courses&&<><div className='flow-course-selectors'><label>来源课程<select value={courseId} disabled={disabled||busy} onChange={e=>{invalidate();setCourseId(e.target.value);setVersionId(courses.find(c=>c.courseId===e.target.value)?.versions[0]?.blueprintId??'');}}><option value=''>请选择课程</option>{courses.map(c=><option key={c.courseId} value={c.courseId}>{c.title}{!c.available?' · 暂不可承接':''}</option>)}</select></label>
 <label>起始版本<select value={versionId} disabled={disabled||busy||!selected?.available} onChange={e=>{invalidate();setVersionId(e.target.value);}}>{selected?.versions.map(v=><option key={v.blueprintId} value={v.blueprintId}>{v.blueprintId} · {v.title}</option>)}</select></label></div>
 {selected&&!selected.available&&<p role='note'>{selected.reason??'该课程没有可承接的已批准设计与大纲。可切回新课程需求重新创作。'}</p>}
 <label>本次创作要求（可选）<textarea rows={2} value={brief} disabled={disabled||busy} placeholder='例如：讲得生活化一些，先做好第一个小活动。' onChange={e=>{invalidate();setBrief(e.target.value);}}/></label>
 <button className='button secondary' disabled={disabled||busy||!selected?.available||!versionId} onClick={()=>void prepare()}>{busy?'正在冻结来源…':'准备所选课程'}</button>
 {prepared&&<p role='status'>已冻结来源：{prepared.source.title} · {prepared.source.blueprintId}；从活动规划开始。{prepared.source.excludedVersionIds.length>0&&`前序版本 ${prepared.source.excludedVersionIds.join('、')} 不纳入派生课程，不复制掌握证据。`}</p>}
 </>}
 </section>;
}
