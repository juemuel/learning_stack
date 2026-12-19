import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
const base='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/',stage='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend/stage/';
async function edit(file,fn){const value=fn(await readFile(base+file,'utf8'));await mkdir(dirname(stage+file),{recursive:true});await writeFile(stage+file,value);}
await edit('src/web/components/PromptFlowRunPanel.tsx',s=>{
 s='import {WorkbenchLibrary} from "./WorkbenchLibrary.js";\nimport {WorkbenchPublications} from "./WorkbenchPublications.js";\nimport {createWorkbenchLibraryClient,type WorkbenchLibraryClient} from "../api/workbench-library-client.js";\n'+s;
 s=s.replace('candidateClient:suppliedCandidateClient, enabled','candidateClient:suppliedCandidateClient, libraryClient:suppliedLibraryClient, enabled').replace('candidateClient?:WorkbenchCandidateClient; enabled','candidateClient?:WorkbenchCandidateClient; libraryClient?:WorkbenchLibraryClient; enabled');
 s=s.replace('const [sourceMode,setSourceMode]', 'const [libraryClient]=useState(()=>suppliedLibraryClient??createWorkbenchLibraryClient());\n  const [inputOpen,setInputOpen]=useState(()=>!new URLSearchParams(window.location.search).get("flowId"));\n  const [libraryOpen,setLibraryOpen]=useState(true);\n  const [libraryRefresh,setLibraryRefresh]=useState(0);\n  const [sourceCourseId,setSourceCourseId]=useState<string>();\n  const inputTrigger=useRef<HTMLButtonElement>(null);\n  const [inflight,setInflight]=useState<FlowRun|null>(null);\n  const inflightRef=useRef(inflight);inflightRef.current=inflight;\n  const [inflightError,setInflightError]=useState<string|null>(null);\n  const [inflightRetry,setInflightRetry]=useState(0);\n  const [sourceMode,setSourceMode]');
 s=s.replace('setReadError(null); setReading(false);','setReadError(null); setReading(false);\n        if (inflightRef.current?.flowId===result.flowId || (!inflightRef.current&&isRunning(result))) setInflight(result);');
 const marker='  useEffect(() => {\r\n    const measure';
 const effect=`  useEffect(()=>{if(!inflight||inflight.flowId===flowId||!isRunning(inflight)||!enabled)return;const id=inflight.flowId;let cancelled=false,timer:ReturnType<typeof setTimeout>|undefined;const controller=new AbortController();const poll=async()=>{try{const result=await client.get(id,controller.signal);if(cancelled)return;if(result.flowId!==id)throw Error("运行记录身份不匹配");setInflightError(null);setInflight(current=>current?.flowId===id&&current.revision<=result.revision?result:current);if(isRunning(result))timer=setTimeout(()=>void poll(),1000);else setLibraryRefresh(v=>v+1);}catch(e){if(!cancelled)setInflightError(message(e));}};void poll();return()=>{cancelled=true;controller.abort();if(timer)clearTimeout(timer);};},[client,inflight?.flowId,flowId,inflightRetry,enabled]);
  useEffect(()=>{if(inputOpen)briefInput.current?.focus();},[inputOpen]);
`;
 s=s.replace(marker,effect+marker);
 s=s.replace('busy || !!isRunning(visibleRun) || !!submission','busy || !!isRunning(inflight) || !!isRunning(visibleRun) || !!submission');
 s=s.replace('setSourceMode("new");setFrozenSource(null);','setInputOpen(true);setSourceCourseId(undefined);setSourceMode("new");setFrozenSource(null);');
 s=s.replace('setSettingsOpen(false); setRun(null); setReadError(null); setSubmission("submitting");','setInputOpen(false); setSettingsOpen(false); setRun(null); setReadError(null); setSubmission("submitting");');
 s=s.replace(' || (flowTarget.current && flowTarget.current !== result.flowId)','');
 s=s.replace('intent.current = null; setSubmission(null); setRun(result);\r\n        mergeSearch(next => { next.set("flowId", result.flowId); });','intent.current = null; setSubmission(null); setInflight(result); setLibraryRefresh(v=>v+1);\n        if(!flowTarget.current||flowTarget.current===result.flowId){setRun(result);mergeSearch(next=>next.set("flowId",result.flowId));}');
 s=s.replace('if (event.key === "Escape" && (selected || auxiliary))','if(event.key==="Escape"&&inputOpen){event.preventDefault();setInputOpen(false);inputTrigger.current?.focus();} else if (event.key === "Escape" && (selected || auxiliary))');
 const toolbarStart=s.indexOf('      <div className="flow-unified-toolbar"');const toolbarEnd=s.indexOf('</div>',toolbarStart)+6;
 let toolbar=s.slice(toolbarStart,toolbarEnd);s=s.slice(0,toolbarStart)+s.slice(toolbarEnd);
 toolbar=toolbar.replace('busy || isRunning(visibleRun) || !!readError','busy || isRunning(inflight) || (submission!=="unknown"&&(isRunning(visibleRun)||!!readError))');
 toolbar=toolbar.replace('<strong>', '<button type="button" className="button secondary" aria-expanded={libraryOpen} onClick={()=>setLibraryOpen(v=>!v)}>记录与课程</button><button ref={inputTrigger} type="button" className="button secondary" aria-expanded={inputOpen} onClick={()=>setInputOpen(true)}>编辑下次输入</button><strong>');
 s=s.replace('    <div className="flow-controls">',toolbar+`\n    <div className="workbench-viewing-bar"><span>正在查看</span><code>{flowId??"尚无执行记录"}</code>{inflight&&inflight.flowId!==flowId&&<><button className="button secondary" onClick={()=>{setInputOpen(false);mergeSearch(next=>next.set("flowId",inflight.flowId));}}>返回本次运行记录</button><span>{terminalLabel[inflight.status]}</span></>}{inflightError&&<button className="button secondary" onClick={()=>setInflightRetry(v=>v+1)}>运行记录读取中断 · 重读</button>}</div>\n    <div className="workbench-input-overlay" hidden={!inputOpen} role={inputOpen?"dialog":undefined} aria-label="下次创作输入"><header><h2>下次创作输入</h2><button type="button" className="button secondary" onClick={()=>{setInputOpen(false);inputTrigger.current?.focus();}}>完成输入 · 返回画布</button></header><div className="flow-controls">`);
 s=s.replace('<WorkbenchCourseSourcePicker client={candidateClient}', '<WorkbenchCourseSourcePicker initialCourseId={sourceCourseId} client={candidateClient}');
 s=s.replace('    </div>\r\n    {error &&','    </div></div>\r\n    <div className="workbench-run-notices">\n    {error &&');
 s=s.replace('    {trialSummary}\r\n    <div ref={region}', '    {visibleRun&&<WorkbenchPublications flowId={visibleRun.flowId} client={libraryClient} refresh={libraryRefresh}/>}\n    {trialSummary}\n    </div><div className={`workbench-main ${libraryOpen?"with-library":""}`}>\n    {libraryOpen&&<aside className="workbench-library-panel"><header><strong>记录与课程</strong><button className="button secondary" onClick={()=>setLibraryOpen(false)}>收起</button></header><WorkbenchLibrary client={libraryClient} candidateClient={candidateClient} selectedFlowId={flowId??undefined} refresh={libraryRefresh} onSelectFlow={id=>{setInputOpen(false);setSelected(null);setAuxiliary(null);mergeSearch(next=>next.set("flowId",id));}} onChooseCourse={course=>{setSourceCourseId(course.courseId);setFrozenSource(null);setSourceMode("existing");setInputOpen(true);}}/></aside>}\n    <div ref={region}');
 s=s.replace('    </div>\r\n  </section>;', '    </div></div>\r\n  </section>;');
 return s;
});
await edit('src/web/components/WorkbenchCourseSourcePicker.tsx',s=>s.replace('{client,disabled,onPrepared}', '{client,disabled,onPrepared,initialCourseId}').replace('onPrepared:(source:FrozenWorkbenchSource|null)=>void}', 'onPrepared:(source:FrozenWorkbenchSource|null)=>void;initialCourseId?:string}').replace(' const selected=courses?', ' useEffect(()=>{if(!initialCourseId||!courses)return;generation.current++;freezeController.current?.abort();setPrepared(null);callback.current(null);setCourseId(initialCourseId);setVersionId(courses.find(c=>c.courseId===initialCourseId)?.versions[0]?.blueprintId??\'\');},[initialCourseId,courses]);\n const selected=courses?'));
await edit('src/web/pages/PromptWorkbenchPage.tsx',s=>s.replace('<h1>AI 提示词工作台</h1>','<h1>AI 提示词工作台</h1>').replace('<details className="prompt-unified-config">','<details className="prompt-unified-config" onKeyDown={event=>{if(event.key==="Escape"){event.currentTarget.open=false;event.currentTarget.querySelector<HTMLElement>("summary")?.focus();}}}>').replace('aria-label="配置状态">','aria-label="配置状态"><button className="button secondary config-overlay-close" onClick={event=>{const details=event.currentTarget.closest("details");if(details){details.open=false;details.querySelector<HTMLElement>("summary")?.focus();}}}>关闭配置 · 返回画布</button>'));
for(const file of ['src/web/pages/CourseDetailPage.tsx','src/web/pages/VersionLearningPage.tsx'])await edit(file,s=>{s='import {WorkbenchCourseReturn} from "../components/WorkbenchCourseReturn.js";\n'+s; if(file.includes('CourseDetail'))return s.replace('<Link className="back-link"','<WorkbenchCourseReturn courseId={courseId??""}/><Link className="back-link"');return s.replaceAll('<section className="version-learning">','<section className="version-learning"><WorkbenchCourseReturn courseId={courseId??""}/>');});
await edit('src/web/pages/WorkbenchLearningPreviewPage.tsx',s=>{s='import {WorkbenchPublications} from "../components/WorkbenchPublications.js";\nimport {createWorkbenchLibraryClient,type WorkbenchLibraryClient} from "../api/workbench-library-client.js";\n'+s;s=s.replace('candidate,client,initialCourse}', 'candidate,client,initialCourse,libraryClient}').replace('initialCourse:boolean}', 'initialCourse:boolean;libraryClient:WorkbenchLibraryClient}');s=s.replace("  return <>\n", "  return <>\n");s=s.replace("<header className='workbench-preview-header'>", "<WorkbenchPublications flowId={candidate.flowId} client={libraryClient} refresh={result?1:0}/><header className='workbench-preview-header'>");s=s.replace('client:supplied}', 'client:supplied,libraryClient:suppliedLibrary}').replace('client?:WorkbenchCandidateClient}', 'client?:WorkbenchCandidateClient;libraryClient?:WorkbenchLibraryClient}');s=s.replace(" const {flowId=''}=useParams();", " const [libraryClient]=useState(()=>suppliedLibrary??createWorkbenchLibraryClient());\n const {flowId=''}=useParams();");s=s.replace('candidate={visible.candidate} client={client}', 'candidate={visible.candidate} client={client} libraryClient={libraryClient}');return s;});
await edit('src/web/styles.css',s=>s+`
/* Workbench: fixed desktop budget, drawers never consume canvas height. */
.content:has(.prompt-unified-page){padding:6px 12px;}
.prompt-unified-page{position:relative;height:calc(100dvh - 68px);min-height:0;gap:4px;overflow:hidden;}
.prompt-unified-page>h1{font-size:17px;line-height:28px;margin:0;flex:none;}
.prompt-unified-page>.prompt-unified-config{position:absolute;right:0;top:0;z-index:45;margin:0;}
.prompt-unified-config>summary{padding:4px 12px;line-height:20px;}
.prompt-unified-config[open]>.prompt-config-state{position:fixed;inset:80px 24px 24px auto;width:min(740px,calc(100vw - 48px));max-height:none;overflow:auto;box-shadow:0 16px 60px #0003;background:var(--surface,#fff);z-index:80;padding:18px;border:1px solid #cbd5e1;border-radius:12px;}
.prompt-unified-page>.error-panel,.prompt-unified-page>p[role=status]{position:absolute;top:34px;z-index:60;background:white;}
.flow-run-panel{position:relative;min-height:0;gap:4px;overflow:hidden;}
.flow-unified-toolbar{flex:none;flex-wrap:nowrap;overflow-x:auto;min-height:34px;max-height:38px;margin:0;padding:0;gap:6px;}
.flow-unified-toolbar strong{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:320px;}
.flow-unified-toolbar .button,.workbench-viewing-bar .button{padding:4px 8px;min-height:28px;white-space:nowrap;}
.flow-unified-toolbar>.muted{display:none;}
.workbench-viewing-bar{display:flex;align-items:center;gap:8px;min-height:24px;max-height:28px;font-size:12px;overflow:auto;white-space:nowrap;flex:none;}
.workbench-input-overlay{position:absolute;inset:0 0 0 auto;width:min(760px,100%);z-index:65;padding:18px;background:var(--surface,#fff);border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 16px 60px #0003;overflow:auto;}
.workbench-input-overlay[hidden]{display:none;}
.workbench-input-overlay>header,.workbench-library-panel>header{display:flex;align-items:center;justify-content:space-between;gap:8px;}
.workbench-input-overlay h2{margin:0;font-size:18px;}
.workbench-input-overlay .flow-controls{max-height:none;overflow:visible;}
.workbench-main{display:flex;flex:1;min-height:0;gap:8px;overflow:hidden;}
.workbench-library-panel{width:218px;flex:none;border:1px solid #cbd5e1;border-radius:8px;padding:8px;overflow:auto;background:var(--surface,#fff);}
.workbench-library-panel>header{font-size:13px;margin-bottom:8px;}
.workbench-library{display:flex;flex-direction:column;gap:8px;font-size:12px;}
.workbench-library input,.workbench-library select{width:100%;min-width:0;}
.workbench-library nav{display:flex;gap:4px;}.workbench-library article{border-bottom:1px solid #e2e8f0;padding:8px 0;}.workbench-library article button{white-space:normal;text-align:left;}
.workbench-library .button{padding:5px 7px;font-size:12px;}
.workbench-run-notices{position:absolute;left:228px;right:12px;top:70px;z-index:35;max-height:180px;overflow:auto;pointer-events:none;}
.workbench-run-notices:empty{display:none;}.workbench-run-notices>*{pointer-events:auto;}
.workbench-run-notices>.flow-phase{position:fixed;bottom:2px;left:230px;right:12px;display:flex;gap:12px;max-height:28px;overflow:auto;background:#fff;white-space:nowrap;font-size:11px;}
.workbench-run-notices>.flow-phase .button{padding:2px 6px;min-height:22px;}
.workbench-run-notices>.flow-preview-actions{padding:4px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;}
.workbench-run-notices>.flow-preview-actions .muted{display:none;}
.workbench-run-notices>.flow-evidence-drawer{background:#fff;}
.workbench-run-notices>.flow-evidence-drawer[open]{max-height:140px;overflow:auto;}
.workbench-main>.flow-canvas-workspace{flex:1;min-width:0;min-height:0;}
.flow-canvas-workspace .prompt-flow-canvas{min-height:0;height:100%;}
.flow-canvas-workspace .flow-canvas-toolbar{flex-wrap:nowrap;overflow-x:auto;min-height:30px;max-height:36px;white-space:nowrap;}
.workbench-main .prompt-canvas-toolbar{flex-wrap:nowrap;overflow-x:auto;max-height:36px;white-space:nowrap;}
.workbench-main .prompt-canvas-viewport{flex:1;min-height:0;}
.workbench-course-return{display:inline-block;margin:4px 10px 4px 0;font-size:13px;}
.workbench-publications{display:flex;gap:6px;flex-wrap:wrap;background:#fff;font-size:12px;}
@media(max-width:900px){.workbench-library-panel{position:absolute;inset:68px auto 0 0;width:min(280px,85%);z-index:50;box-shadow:8px 0 32px #0002;}.workbench-run-notices{left:8px;}.flow-unified-toolbar strong{display:none;}.workbench-run-notices>.flow-phase{left:8px;}.prompt-unified-page{height:calc(100dvh - 68px);min-height:0;}.flow-run-panel{overflow:hidden;}.workbench-main .prompt-canvas-viewport{min-height:0;height:auto;}}
`);
