import {readFile,writeFile,mkdir} from 'node:fs/promises';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio',stage='D:/proj/learning_stack/docs/superpowers/progress/workbench-learning-preview/frontend/stage';
let src=await readFile(app+'/src/web/components/PromptFlowRunPanel.tsx','utf8');
src=src.replace('import { useSearchParams }','import { Link, useSearchParams }');
src='import {WorkbenchCourseSourcePicker} from "./WorkbenchCourseSourcePicker.js";\nimport {createWorkbenchCandidateClient,type WorkbenchCandidateClient} from "../api/workbench-candidate-client.js";\nimport type {FrozenWorkbenchSource} from "../../shared/workbench-candidate-contracts.js";\n'+src;
src=src.replace('client: suppliedClient, enabled','client: suppliedClient, candidateClient:suppliedCandidateClient, enabled').replace('client?: PromptFlowClient; enabled?:','client?: PromptFlowClient; candidateClient?:WorkbenchCandidateClient; enabled?:');
src=src.replace('  const [workspace,','  const [candidateClient]=useState(()=>suppliedCandidateClient??createWorkbenchCandidateClient());\n  const [sourceMode,setSourceMode]=useState<"new"|"existing">("new");\n  const [frozenSource,setFrozenSource]=useState<FrozenWorkbenchSource|null>(null);\n  const [workspace,');
src=src.replace('const formSignature = JSON.stringify([promptBundle,','const formSignature = JSON.stringify([sourceMode,frozenSource?.sourceRef,promptBundle,');
src=src.replace('    setFlowKind("adaptive-activity"); setStartNodeId("course-contract");','    setSourceMode("new");setFrozenSource(null);\n    setFlowKind("adaptive-activity"); setStartNodeId("course-contract");');
src=src.replace('    if (contextSource === "simple" && !canUseSimple)',`    if(sourceMode==="existing"){
      if(!frozenSource||flowKind!=="adaptive-activity"||startNodeId!=="activity-plan"||contextSource!=="custom"||historyEnabled||continuationMode!=="first-slot-only"||contextText!==JSON.stringify(frozenSource.startContext,null,2))throw new Error("请重新准备所选课程；起点或输入已变更。");
      return {flowKind,startNodeId,promptBundle:structuredClone(promptBundle),transferBundle:structuredClone(working),contextSource:"custom",startContext:structuredClone(frozenSource.startContext),sourceRef:frozenSource.sourceRef,continuationMode};
    }
    if (contextSource === "simple" && !canUseSimple)`);
src=src.replace('        setFlowKind("adaptive-activity"); setStartNodeId("activity-editor");','        setSourceMode("new");setFrozenSource(null);\n        setFlowKind("adaptive-activity"); setStartNodeId("activity-editor");');
src=src.replace('    <div className="flow-controls">',`    <div className="flow-controls">
      <label className="flow-source-choice">创作来源<select value={sourceMode} disabled={newTopicBlocked} onChange={event=>{setSourceMode(event.target.value as "new"|"existing");setFrozenSource(null);if(event.target.value==="new")newTopic();}}><option value="new">新课程需求</option><option value="existing">基于已有课程</option></select></label>
      {sourceMode==="existing"&&<WorkbenchCourseSourcePicker client={candidateClient} disabled={newTopicBlocked} onPrepared={value=>{setFrozenSource(value);if(!value)return;setFlowKind("adaptive-activity");setStartNodeId("activity-plan");setContextSource("custom");setContextText(JSON.stringify(value.startContext,null,2));setHistoryEnabled(false);setContinuationMode("first-slot-only");setPreparedEditor(null);setWorking(current=>{if(!current)return current;const next=structuredClone(current);next.steps["version-select"].safeOps=[{op:"select-version",selector:{kind:"id",value:value.source.blueprintId}}];next.steps["slot-select"].safeOps=[{op:"select-slot",selector:{kind:"index",value:0}}];return next;});}}/>}`);
src=src.replace('{canUseSimple && contextSource === "simple" && <div','{sourceMode==="new" && canUseSimple && contextSource === "simple" && <div');
src=src.replace('    {editorSourceAvailable && <button',`    {visibleRun?.flowKind==="adaptive-activity"&&visibleRun.status==="succeeded"&&visibleRun.steps.some(step=>step.templateStepId==="activity-final-gate"&&step.status==="succeeded")&&<div className="flow-preview-actions"><Link className="button" to={"/author/prompts/flows/"+encodeURIComponent(visibleRun.flowId)+"/preview"}>预览学习效果</Link><Link className="button secondary" to={"/author/prompts/flows/"+encodeURIComponent(visibleRun.flowId)+"/preview?view=course"}>查看课程预览</Link><span className="muted">采用本次实际定稿 · 预览试答不计入进度</span></div>}
    {editorSourceAvailable && <button`);
await writeFile(stage+'/src/web/components/PromptFlowRunPanel.tsx',src);
let appFile=await readFile(app+'/src/web/app/App.tsx','utf8');appFile='import {WorkbenchLearningPreviewPage} from "../pages/WorkbenchLearningPreviewPage.js";\n'+appFile;appFile=appFile.replace('<Route path="/author/prompts"','<Route path="/author/prompts/flows/:flowId/preview" element={<WorkbenchLearningPreviewPage/>}/>\n              <Route path="/author/prompts"');await mkdir(stage+'/src/web/app',{recursive:true});await writeFile(stage+'/src/web/app/App.tsx',appFile);
let styles=await readFile(app+'/src/web/styles.css','utf8');styles+=`\n/* Workbench uses shared learning presentation with isolated preview actions. */
.workbench-learning-preview {max-width:1200px;margin:auto;}
.workbench-preview-header,.preview-activity-heading {display:flex;justify-content:space-between;align-items:flex-start;gap:20px;flex-wrap:wrap;}
.workbench-preview-header h1,.preview-activity-heading h2 {margin-top:0;}
.preview-tabs,.flow-preview-actions {display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:20px 0;}
.preview-course,.preview-publish-confirm {padding:24px;border:1px solid var(--border,#d9e1ea);border-radius:16px;background:var(--panel,#fff);margin:20px 0;}
.preview-publish-confirm label {display:grid;gap:8px;max-width:640px;margin:16px 0;}
.preview-publish-confirm input {width:100%;padding:10px;}
.preview-slots {margin:12px 0;line-height:2;}
.flow-source-choice {display:flex;align-items:center;gap:12px;margin-bottom:12px;}
.flow-source-choice select {width:auto;}
.flow-course-selectors {display:grid;grid-template-columns:1fr 1fr;gap:16px;}
.workbench-course-source label {display:grid;gap:6px;}
.workbench-course-source textarea {width:100%;margin-bottom:12px;}
@media(max-width:700px){.flow-course-selectors{grid-template-columns:1fr}.preview-course,.preview-publish-confirm{padding:16px}.workbench-preview-header>.button{width:100%}}
`;await writeFile(stage+'/src/web/styles.css',styles);
