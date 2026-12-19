import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import type {WorkbenchPublication,WorkbenchPublicationsResult} from '../../shared/workbench-library-contracts.js';
import type {WorkbenchLibraryClient} from '../api/workbench-library-client.js';
export function WorkbenchPublicationLinks({publications}:{publications:WorkbenchPublication[]}){return <>{publications.map((p,index)=><div className='workbench-publication' key={p.createdAt+':'+p.result?.courseId+':'+index}>{p.state==='completed'&&p.availability==='available'&&p.result?<Link to={p.result.courseUrl}>进入正式课程 · {p.title}</Link>:<span>{p.title} · {p.state==='pending'?'发布结果待确认':p.availability==='missing'?'正式课程暂不存在':'发布关系暂不可确认'}</span>}</div>)}</>;}
export function WorkbenchPublications({flowId,client,refresh=0}:{flowId:string;client:WorkbenchLibraryClient;refresh?:number}){
 const [state,setState]=useState<{id:string;value?:WorkbenchPublicationsResult;error?:string}|null>(null),[retry,setRetry]=useState(0);
 useEffect(()=>{let cancelled=false;const c=new AbortController();setState(null);void client.publications(flowId,c.signal).then(value=>{if(!cancelled)setState({id:flowId,value});}).catch(e=>{if(!cancelled)setState({id:flowId,error:e instanceof Error?e.message:'无法读取发布记录'});});return()=>{cancelled=true;c.abort();};},[client,flowId,retry,refresh]);const v=state?.id===flowId?state:null;
 return <div className='workbench-publications'>{v?.value&&<><WorkbenchPublicationLinks publications={v.value.publications}/>{v.value.issues.map(issue=><p key={issue} className='muted'>{issue}</p>)}</>}{v?.error&&<p className='muted'>正式课程关系暂不可读 <button className='button secondary' onClick={()=>setRetry(v=>v+1)}>重读发布记录</button></p>}</div>;
}
