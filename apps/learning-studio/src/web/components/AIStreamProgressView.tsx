import type {AIStreamProgress} from '../../shared/ai-stream-progress.js';
const time=(value:string|null)=>value?new Date(value).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'尚未收到';
export function AIStreamProgressView({progress}:{progress:AIStreamProgress}){
 const state=progress.doneAt?'供应商流已结束':progress.contentCharacters>0?'正在返回正文':progress.reasoningCharacters>0?'正在返回推理，尚无正文':progress.firstByteAt?'收到数据，尚无正文':'等待供应商首包';
 return <section className="ai-stream-progress" aria-label="AI 响应进度">
  <strong>{state}</strong>
  <p>正文 {progress.contentCharacters} 字符 · 推理 {progress.reasoningCharacters} 字符 · 已接收 {progress.bytesReceived} 字节</p>
  <p className="muted">首包：{time(progress.firstByteAt)} · 最后数据：{time(progress.lastDataAt)}{progress.finishReason?` · 结束原因：${progress.finishReason}`:''}</p>
 </section>;
}
