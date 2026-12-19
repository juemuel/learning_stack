import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import type {WorkbenchCourseOrigin} from '../../shared/workbench-library-contracts.js';
import {createWorkbenchLibraryClient,type WorkbenchLibraryClient} from '../api/workbench-library-client.js';
export function WorkbenchCourseReturn({courseId,client:supplied,label='返回创作工作台',showMissing=false}:{courseId:string;client?:WorkbenchLibraryClient;label?:string;showMissing?:boolean}){
 const [client]=useState(()=>supplied??createWorkbenchLibraryClient());const [state,setState]=useState<{id:string;origin:WorkbenchCourseOrigin|null;error?:string}|null>(null);const [retry,setRetry]=useState(0);
 useEffect(()=>{let cancelled=false;const c=new AbortController();setState(null);if(courseId)void client.origin(courseId,c.signal).then(value=>{if(!cancelled&&(!value.origin||value.origin.courseId===courseId))setState({id:courseId,origin:value.origin});}).catch(e=>{if(!cancelled)setState({id:courseId,origin:null,error:e instanceof Error?e.message:'读取来源失败'});});return()=>{cancelled=true;c.abort();};},[client,courseId,retry]);
 const visible=state?.id===courseId?state:null;
 return visible?.origin?<Link className='back-link workbench-course-return' to={'/author/prompts?flowId='+encodeURIComponent(visible.origin.flowId)}>{label}</Link>:showMissing?<p className='muted'>{visible?.error?<>{visible.error} <button className='button secondary' onClick={()=>setRetry(v=>v+1)}>重读关联记录</button></>:visible?'可用于新创作，暂无本工作台执行记录':'正在确认创作记录…'}</p>:null;
}
