import {WorkbenchPublications} from "../components/WorkbenchPublications.js";
import {createWorkbenchLibraryClient,type WorkbenchLibraryClient} from "../api/workbench-library-client.js";
import {useEffect,useRef,useState} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import type {WorkbenchCandidate,WorkbenchPublishInput,WorkbenchPublishResult} from '../../shared/workbench-candidate-contracts.js';
import {judgeAnswer,sanitizeQuestion} from '../../shared/question-judging.js';
import type {LearningViewDTO} from '../api/learning-client.js';
import {ApiError} from '../api/authoring-client.js';
import {createWorkbenchCandidateClient,type WorkbenchCandidateClient} from '../api/workbench-candidate-client.js';
import {ActivityTeachingView} from '../components/ActivityTeachingView.js';
function publishStorageKey(candidate:WorkbenchCandidate){return `workbench-publish-intent:${candidate.flowId}:${candidate.outputHash}`;}
function readPublishIntent(candidate:WorkbenchCandidate):WorkbenchPublishInput|null{
 try{
  const raw=window.sessionStorage.getItem(publishStorageKey(candidate));if(!raw)return null;
  const value:unknown=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const record=value as Record<string,unknown>;if(Object.keys(record).sort().join(',')!=='body,flowId'||record.flowId!==candidate.flowId||!record.body||typeof record.body!=='object'||Array.isArray(record.body))return null;
  const body=record.body as Record<string,unknown>;
  if(Object.keys(body).sort().join(',')!=='clientRequestId,expectedOutputHash,title'||body.expectedOutputHash!==candidate.outputHash||typeof body.clientRequestId!=='string'||!body.clientRequestId.trim()||body.clientRequestId.length>255||typeof body.title!=='string'||!body.title.trim()||body.title.length>200)return null;
  return body as unknown as WorkbenchPublishInput;
 }catch{return null;}
}
function persistPublishIntent(candidate:WorkbenchCandidate,body:WorkbenchPublishInput|null){
 try{if(body)window.sessionStorage.setItem(publishStorageKey(candidate),JSON.stringify({flowId:candidate.flowId,body}));else window.sessionStorage.removeItem(publishStorageKey(candidate));}catch{/* The same-page intent remains available if storage is unavailable. */}
}
function PreviewActivity({candidate}:{candidate:WorkbenchCandidate}){
 const [answers,setAnswers]=useState<Record<string,unknown>>({});
 const [outcomes,setOutcomes]=useState<Record<string,{result:string;feedback:string}>>({});
 const payload=candidate.activityPayload;
 const satisfied=new Set(Object.entries(outcomes).filter(([,v])=>v.result==='correct').map(([key])=>key));
 const submit=(bindingId:string)=>{
  const binding=payload.activity.questionBindings.find(b=>b.bindingId===bindingId),q=payload.questions.find(q=>q.id===binding?.questionId);if(!q)return;
  const result=judgeAnswer(q,answers[bindingId]);
  const feedback=result==='self-checked'?'本人自评已记录在本次预览；不表示已掌握。':result==='recalled'?'本次回忆已记录在预览；没有执行 AI 判分。':q.feedback[result];
  setOutcomes(prev=>({...prev,[bindingId]:{result,feedback:feedback+(q.type==='short-answer'&&q.aiEnhanceFeedback?'（仅规则判定，预览未执行 AI 增强判分）':'')}}));
 };
 return <section className='version-learning-activity'><div className='preview-activity-heading'><div><h2>{payload.activity.title}</h2><p className='muted'>{payload.activity.purpose}</p></div><button className='button secondary' onClick={()=>{setAnswers({});setOutcomes({});}}>重置试答</button></div>
 <ActivityTeachingView activity={payload.activity} questions={payload.questions.map(sanitizeQuestion) as LearningViewDTO['questions']} answers={answers} outcomes={outcomes} satisfiedBindings={satisfied} busyBindingId={null} onAnswerChange={(bindingId,answer)=>setAnswers(prev=>({...prev,[bindingId]:answer}))} onSubmit={submit} practiceInstruction='本地试答，只用于查看学习效果；不写入正式进度。'/></section>;
}
function CandidatePreview({candidate,client,initialCourse,libraryClient}:{candidate:WorkbenchCandidate;client:WorkbenchCandidateClient;initialCourse:boolean;libraryClient:WorkbenchLibraryClient}){
 const [tab,setTab]=useState<'activity'|'course'>(initialCourse?'course':'activity');
 const [restored]=useState(()=>readPublishIntent(candidate));
 const [confirm,setConfirm]=useState(restored!==null),[title,setTitle]=useState(restored?.title??candidate.course?.outline.title??candidate.activityPayload.activity.title);
 const [status,setStatus]=useState<'idle'|'submitting'|'unknown'|'done'>(restored?'unknown':'idle');const [error,setError]=useState<string|null>(null),[result,setResult]=useState<WorkbenchPublishResult|null>(null);
 const intent=useRef<WorkbenchPublishInput|null>(restored),busy=useRef(false),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const publish=async()=>{
  if(busy.current||!candidate.publication.eligible)return;busy.current=true;setStatus('submitting');setError(null);
  const body=intent.current??{clientRequestId:crypto.randomUUID(),expectedOutputHash:candidate.outputHash,title:title.trim()};intent.current=body;persistPublishIntent(candidate,body);
  try{const saved=await client.publish(candidate.flowId,structuredClone(body));persistPublishIntent(candidate,null);if(mounted.current){setResult(saved);setStatus('done');intent.current=null;}}
  catch(cause){const rejected=cause instanceof ApiError&&cause.status>=400&&cause.status<500&&cause.status!==408;if(rejected){intent.current=null;persistPublishIntent(candidate,null);}if(mounted.current){setStatus(rejected?'idle':'unknown');setError(cause instanceof Error?cause.message:'发布失败');}}finally{busy.current=false;}
 };
 return <>
  <WorkbenchPublications flowId={candidate.flowId} client={libraryClient} refresh={result?1:0}/><header className='workbench-preview-header'><div><h1>学习效果预览</h1><p className='sandbox-note'>预览 · 试答不计入学习进度</p><p className='muted'>{candidate.source?`来源：${candidate.source.title} · ${candidate.source.blueprintId}`:'本次实际生成教材'} · 结构与确定性检查通过，教学质量待验收。</p></div><button className='button' disabled={!candidate.publication.eligible||status==='done'} onClick={()=>setConfirm(true)}>发布为新课程</button></header>
  {!candidate.publication.eligible&&<div role='note' className='sandbox-note'>{candidate.publication.reasons.map(reason=><p key={reason}>{reason}</p>)}</div>}
  <nav className='preview-tabs' aria-label='预览视图'><button className={tab==='activity'?'button':'button secondary'} aria-pressed={tab==='activity'} onClick={()=>setTab('activity')}>活动预览</button><button className={tab==='course'?'button':'button secondary'} aria-pressed={tab==='course'} onClick={()=>setTab('course')}>课程预览</button></nav>
  {tab==='activity'?<PreviewActivity key={candidate.flowId+':'+candidate.outputHash} candidate={candidate}/>:<section className='preview-course'>
   {candidate.course?<><h2>{candidate.course.outline.title}</h2><p>{candidate.course.outline.description}</p><p className='preview-competency-goal'><strong>课程目标：</strong>{candidate.course.contractDraft.contract.competencyGoal}</p><ol className='version-list'>{candidate.course.outline.versionBlueprints.map(v=><li key={v.id}><strong>{v.id} · {v.title}</strong><p>{v.learningGoal}</p>{v.id===candidate.context.blueprint.id?<ol className='preview-slots'>{candidate.plan.slots.map(slot=><li key={slot.slotId}>{slot.slotId===candidate.activityPayload.activity.id?<button className='button secondary' onClick={()=>setTab('activity')}>{slot.title} · 已生成，预览</button>:`${slot.title} · 尚未生成`}{slot.goal&&<p className='activity-directory-goal'>{slot.goal}</p>}</li>)}</ol>:<p className='muted'>尚未生成活动教材</p>}</li>)}</ol></>:<><h2>当前活动路线</h2><p>缺少完整、可信的课程设计与大纲，只能预览本次活动。</p><ol>{candidate.plan.slots.map(slot=><li key={slot.slotId}>{slot.title} · {slot.slotId===candidate.activityPayload.activity.id?'本次已生成':'尚未生成'}{slot.goal&&<p className='activity-directory-goal'>{slot.goal}</p>}</li>)}</ol></>}
   {candidate.source&&candidate.source.excludedVersionIds.length>0&&<p className='sandbox-note'>派生课程从 {candidate.source.blueprintId} 开始；前序版本 {candidate.source.excludedVersionIds.join('、')} 不纳入，没有复制前序掌握证据。</p>}
  </section>}
  {confirm&&<section className='preview-publish-confirm' aria-label='确认发布'><h2>确认发布为新课程</h2><p>生成独立的新课程，首个活动采用本次教材，其余活动尚未生成，后续依学习进度生成。</p>{candidate.source&&<p>来源：{candidate.source.title} · 从 {candidate.source.blueprintId} 开始；前序版本 {candidate.source.excludedVersionIds.join('、')||'无'} 不纳入，不复制已完成状态。</p>}<p>本版本 {candidate.plan.slots.length} 个活动：1 个已生成，{Math.max(0,candidate.plan.slots.length-1)} 个待生成。</p>
   <label>新课程标题<input value={title} maxLength={200} disabled={status!=='idle'} onChange={e=>{setTitle(e.target.value);intent.current=null;}}/></label>
   {error&&<p className='error-panel' role='alert'>{error}</p>}
   {status==='unknown'&&<p role='note'>发布结果未确认。再次提交将沿用同一请求，请先确认本次结果。</p>}
   {result?<p role='status'>已发布。<Link className='button' to={result.courseUrl}>进入正式课程</Link></p>:<div className='prompt-actions'><button className='button' disabled={status==='submitting'||!title.trim()} onClick={()=>void publish()}>{status==='submitting'?'正在发布…':status==='unknown'?'确认本次发布结果（同一请求）':'确认发布为新课程'}</button><button className='button secondary' disabled={status==='submitting'||status==='unknown'} onClick={()=>setConfirm(false)}>取消</button></div>}
  </section>}
 </>;
}
export function WorkbenchLearningPreviewPage({client:supplied,libraryClient:suppliedLibrary}:{client?:WorkbenchCandidateClient;libraryClient?:WorkbenchLibraryClient}){
 const [libraryClient]=useState(()=>suppliedLibrary??createWorkbenchLibraryClient());
 const {flowId=''}=useParams();const [search]=useSearchParams();const [client]=useState(()=>supplied??createWorkbenchCandidateClient());
 const [state,setState]=useState<{flowId:string;candidate?:WorkbenchCandidate;error?:string}>({flowId});const [retry,setRetry]=useState(0);
 useEffect(()=>{let cancelled=false;const controller=new AbortController();setState({flowId});void client.candidate(flowId,controller.signal).then(candidate=>{if(!cancelled){if(candidate.flowId!==flowId)throw Error('候选流程身份不一致');setState({flowId,candidate});}}).catch(e=>{if(!cancelled)setState({flowId,error:e instanceof Error?e.message:'无法读取候选教材'});});return()=>{cancelled=true;controller.abort();};},[flowId,client,retry]);
 const visible=state.flowId===flowId?state:null;
 return <section className='workbench-learning-preview version-learning'><Link className='back-link' to={'/author/prompts?flowId='+encodeURIComponent(flowId)}>← 返回提示词工作台</Link>{visible?.error?<div role='alert'><p>{visible.error}</p><button className='button secondary' onClick={()=>setRetry(v=>v+1)}>重新读取预览</button></div>:visible?.candidate?<CandidatePreview key={flowId+':'+visible.candidate.outputHash} candidate={visible.candidate} client={client} libraryClient={libraryClient} initialCourse={search.get('view')==='course'}/>:<p role='status'>正在读取实际定稿教材…</p>}</section>;
}
