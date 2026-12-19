import {WorkbenchLibrary} from "./WorkbenchLibrary.js";
import {WorkbenchPublications} from "./WorkbenchPublications.js";
import {createWorkbenchLibraryClient,type WorkbenchLibraryClient} from "../api/workbench-library-client.js";
import {WorkbenchCourseSourcePicker} from "./WorkbenchCourseSourcePicker.js";
import {createWorkbenchCandidateClient,type WorkbenchCandidateClient} from "../api/workbench-candidate-client.js";
import type {FrozenWorkbenchSource} from "../../shared/workbench-candidate-contracts.js";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { PromptBundle, PromptNodeId, PromptNodeDescriptor } from "../../shared/prompt-contracts.js";
import type { FlowKind, FlowPreview, FlowPreviewInput, FlowRun, FlowStartInput, FlowTransferBundle, FlowWorkspace, TransferTemplateId } from "../../shared/prompt-flow-contracts.js";
import { ApiError } from "../api/authoring-client.js";
import { createPromptFlowClient, type PromptFlowClient } from "../api/prompt-flow-client.js";
import { PromptFlowExecutionCanvas, flowKindLabel, flowStatusLabel } from "./PromptFlowExecutionCanvas.js";
import { PromptFlowElapsed } from "./PromptFlowElapsed.js";
import { FlowJson, PromptFlowStepDetails } from "./PromptFlowStepDetails.js";
import { PromptFlowTransferEditor } from "./PromptFlowTransferEditor.js";
import type { PromptTrialStatus } from "./PromptTrialProgress.js";
import { PromptSidebarResizeHandle } from "./PromptSidebarResizeHandle.js";
import { businessNodeLabel, internalActionLabel, projectBusinessFlow } from "./prompt-flow-business.js";

const isRunning = (run: FlowRun | null) => run?.status === "queued" || run?.status === "running";
const message = (cause: unknown) => cause instanceof Error ? cause.message : "流程操作失败";
const terminalLabel = { queued: "流程已预约", running: "流程执行中", succeeded: "本次试跑完成", failed: "流程失败", interrupted: "流程已中断，未自动续跑" };
const scopeLabel = (kind: FlowKind) => kind === "compat-version" ? "整版生成（兼容）" : "逐活动生成（仅当前活动）";

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
function hasEditorInput(value: unknown): boolean {
  if (!isObject(value) || !isObject(value.originalRequest) || !isObject(value.draft)) return false;
  const request = value.originalRequest, draft = value.draft;
  if (typeof request.system !== "string" || !request.system.trim() || typeof request.user !== "string" || !request.user.trim()) return false;
  try { if (!isObject(JSON.parse(request.user))) return false; } catch { return false; }
  return isObject(draft.activity) && Array.isArray(draft.questions) && draft.questions.every(isObject) &&
    Array.isArray(draft.coveredGoals) && draft.coveredGoals.every(goal => typeof goal === "string") && typeof draft.teachingSummary === "string";
}

export type PromptSidebarBridge = {
  promptNodes?: PromptNodeDescriptor[];
  onPromptSelect?: (nodeId: PromptNodeId | null) => void;
  renderPrompt?: (nodeId: PromptNodeId) => ReactNode;
  renderTest?: (nodeId: PromptNodeId) => ReactNode;
  trialSummary?: ReactNode;
  trialStatus?: PromptTrialStatus | null;
  focusRequest?: { nodeId: PromptNodeId; serial: number; onlyIfIdle?: boolean } | null;
};
/** Owns flow/transfer state; prompt and independent trial controls stay in the Page. */
export function PromptFlowRunPanel({ promptBundle, client: suppliedClient, candidateClient:suppliedCandidateClient, libraryClient:suppliedLibraryClient, enabled = true, updateSearch, promptNodes, onPromptSelect, renderPrompt, renderTest, trialSummary, trialStatus, focusRequest }: { promptBundle: PromptBundle; client?: PromptFlowClient; candidateClient?:WorkbenchCandidateClient; libraryClient?:WorkbenchLibraryClient; enabled?: boolean; updateSearch?: (change: (next: URLSearchParams) => void) => URLSearchParams } & PromptSidebarBridge) {
  const [client] = useState(() => suppliedClient ?? createPromptFlowClient());
  const [candidateClient]=useState(()=>suppliedCandidateClient??createWorkbenchCandidateClient());
  const [libraryClient]=useState(()=>suppliedLibraryClient??createWorkbenchLibraryClient());
  const [inputOpen,setInputOpen]=useState(()=>!new URLSearchParams(window.location.search).get("flowId"));
  const [libraryOpen,setLibraryOpen]=useState(true);
  const [libraryRefresh,setLibraryRefresh]=useState(0);
  const [sourceCourseId,setSourceCourseId]=useState<string>();
  const inputTrigger=useRef<HTMLButtonElement>(null);
  const [inflight,setInflight]=useState<FlowRun|null>(null);
  const inflightRef=useRef(inflight);inflightRef.current=inflight;
  const [inflightError,setInflightError]=useState<string|null>(null);
  const [inflightRetry,setInflightRetry]=useState(0);
  const [sourceMode,setSourceMode]=useState<"new"|"existing">("new");
  const [frozenSource,setFrozenSource]=useState<FrozenWorkbenchSource|null>(null);
  const [workspace, setWorkspace] = useState<FlowWorkspace | null>(null);
  const [working, setWorking] = useState<FlowTransferBundle | null>(null);
  const [flowKind, setFlowKind] = useState<FlowKind>("adaptive-activity");
  const [startNodeId, setStartNodeId] = useState<PromptNodeId>("course-contract");
  const [contextSource, setContextSource] = useState<"simple" | "example" | "custom">("simple");
  const [userBrief, setUserBrief] = useState("");
  const briefInput = useRef<HTMLTextAreaElement>(null);
  const [newTopicFocusRequest, setNewTopicFocusRequest] = useState(0);
  const [flowSettingsOpen, setFlowSettingsOpen] = useState(false);
  const [contextText, setContextText] = useState("{}");
  const [historyEnabled, setHistoryEnabled] = useState(false);
  const [historyText, setHistoryText] = useState('{"previousSummaries":[],"history":[]}');
  const [continuationMode, setContinuationMode] = useState<FlowStartInput["continuationMode"]>("first-slot-only");
  const [preview, setPreview] = useState<FlowPreview | null>(null);
  const [run, setRun] = useState<FlowRun | null>(null);
  const [submission, setSubmission] = useState<"submitting" | "unknown" | null>(null);
  const intent = useRef<FlowStartInput | null>(null);
  const submissionGeneration = useRef(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const [reading, setReading] = useState(false);
  const [restoreId, setRestoreId] = useState("builtin-flow-default");
  const [selected, setSelected] = useState<string | null>(null);
  const [auxiliary, setAuxiliary] = useState<PromptNodeId | null>(null);
  const [auxiliaryOpen, setAuxiliaryOpen] = useState(false);
  const focusedRequest = useRef<number | null>(null);
  const userSelected = useRef(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tab, setTab] = useState<"config" | "artifacts" | "trace" | "prompts" | "test">("artifacts");
  const [preferredWidth, setPreferredWidth] = useState(420);
  const [limits, setLimits] = useState({ minimum: 320, maximum: 732 });
  const region = useRef<HTMLDivElement>(null), sidebar = useRef<HTMLElement>(null);
  const mounted = useRef(true);
  const [search, setSearch] = useSearchParams();
  const flowId = search.get("flowId");
  const flowTarget = useRef(flowId); flowTarget.current = flowId;
  const latestSearch = useRef(search); latestSearch.current = search;
  const mergeSearch = (change: (next: URLSearchParams) => void) => {
    if (updateSearch) { const next = updateSearch(change); latestSearch.current = next; flowTarget.current = next.get("flowId" ); return; }
    const next = new URLSearchParams(latestSearch.current);
    change(next); latestSearch.current = next; flowTarget.current = next.get("flowId");
    setSearch(next, { replace: true });
  };
  const editorPreparation = useRef({ generation: 0, controller: null as AbortController | null });
  const [preparedEditor, setPreparedEditor] = useState<{ flowId: string; contextText: string; continuationMode: FlowStartInput["continuationMode"] } | null>(null);
  const previewGeneration = useRef(0);
  const canUseSimple = flowKind === "adaptive-activity" && startNodeId === "course-contract";
  const formSignature = JSON.stringify([sourceMode,frozenSource?.sourceRef,promptBundle, working, flowKind, startNodeId, contextSource, userBrief, contextText, historyEnabled, historyText, continuationMode]);
  const latestForm = useRef(formSignature); latestForm.current = formSignature;
  useEffect(() => { if (newTopicFocusRequest > 0) briefInput.current?.focus(); }, [newTopicFocusRequest]);
  useEffect(() => () => {
    editorPreparation.current.generation++;
    editorPreparation.current.controller?.abort();
    editorPreparation.current.controller = null;
  }, [flowId, formSignature, enabled]);
  useEffect(() => { previewGeneration.current++; setPreview(null); }, [formSignature]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; submissionGeneration.current++; previewGeneration.current++; }; }, []);
  useEffect(() => { let cancelled = false; const controller = new AbortController(); void client.workspace(controller.signal).then(result => { if (!cancelled) { setWorkspace(result); setWorking(structuredClone((result.draft ?? result.active).bundle)); } }).catch(cause => { if (!cancelled) setError(message(cause)); }); return () => { cancelled = true; controller.abort(); }; }, [client]);
  useEffect(() => {
    if (!flowId) { setReading(false); setReadError(null); return; }
    if (!enabled) return;
    let cancelled = false, timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    setRun(previous => previous?.flowId === flowId ? previous : null); setReading(true);
    const poll = async () => {
      try {
        const result = await client.get(flowId, controller.signal);
        if (cancelled || flowTarget.current !== flowId) return;
        if (result.flowId !== flowId) throw new Error("流程身份不匹配");
        setReadError(null); setReading(false);
        if (inflightRef.current?.flowId===result.flowId || (!inflightRef.current&&isRunning(result))) setInflight(result);
        setRun(previous => previous?.flowId === flowId && previous.revision > result.revision ? previous : result);
        if (isRunning(result)) timer = setTimeout(() => { void poll(); }, 1000);
        else setLibraryRefresh(previous => previous + 1);
      } catch (cause) { if (!cancelled && flowTarget.current === flowId) { setReadError(message(cause)); setReading(false); } }
    };
    void poll();
    return () => { cancelled = true; controller.abort(); if (timer) clearTimeout(timer); };
  }, [client, flowId, readAttempt, enabled]);
  useEffect(()=>{if(!inflight||inflight.flowId===flowId||!isRunning(inflight)||!enabled)return;const id=inflight.flowId;let cancelled=false,timer:ReturnType<typeof setTimeout>|undefined;const controller=new AbortController();const poll=async()=>{try{const result=await client.get(id,controller.signal);if(cancelled)return;if(result.flowId!==id)throw Error("运行记录身份不匹配");setInflightError(null);setInflight(current=>current?.flowId===id&&current.revision<=result.revision?result:current);if(isRunning(result))timer=setTimeout(()=>void poll(),1000);else setLibraryRefresh(v=>v+1);}catch(e){if(!cancelled)setInflightError(message(e));}};void poll();return()=>{cancelled=true;controller.abort();if(timer)clearTimeout(timer);};},[client,inflight?.flowId,flowId,inflightRetry,enabled]);
  useEffect(()=>{if(inputOpen)briefInput.current?.focus();},[inputOpen]);
  useEffect(() => {
    const measure = () => { const width = region.current?.getBoundingClientRect().width || window.innerWidth; const overlay = window.innerWidth <= 900; const maximum = Math.max(1, Math.floor(overlay ? width * 0.92 : width - 292)); setLimits({ minimum: Math.min(overlay ? 220 : 320, maximum), maximum }); };
    measure(); window.addEventListener("resize", measure); const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure); if (region.current) observer?.observe(region.current);
    return () => { window.removeEventListener("resize", measure); observer?.disconnect(); };
  }, [workspace !== null]);
  useEffect(() => { if (enabled && (selected || auxiliary)) sidebar.current?.querySelector<HTMLButtonElement>('[aria-label="关闭流程步骤详情"]')?.focus(); }, [selected, auxiliary, enabled]);
  const saved = workspace ? (workspace.draft ?? workspace.active).bundle : null;
  const dirty = working !== null && JSON.stringify(working) !== JSON.stringify(saved);
  const visibleRun = run && flowId === run.flowId ? run : null;
  const graph = workspace?.registry[visibleRun?.flowKind ?? flowKind];
  const business = graph ? projectBusinessFlow(graph.steps, graph.edges, visibleRun) : null;
  const selectedStage = business?.stages.find(stage => stage.members.some(member => member.templateStepId === selected));
  const template = graph?.steps.find(step => step.templateStepId === selected);
  const record = visibleRun?.steps.find(step => step.templateStepId === selected);
  const promptNodeId = auxiliary ?? selectedStage?.members.find(member => member.kind === "ai")?.nodeId ?? null;
  const promptDescription = promptNodes?.find(node => node.id === promptNodeId);
  const onPromptSelectRef = useRef(onPromptSelect); onPromptSelectRef.current = onPromptSelect;
  useEffect(() => { onPromptSelectRef.current?.(promptNodeId); }, [promptNodeId]);
  useEffect(() => {
    if (!focusRequest || !business || focusedRequest.current === focusRequest.serial) return;
    focusedRequest.current = focusRequest.serial;
    if (focusRequest.onlyIfIdle && userSelected.current) return;
    const member = graph?.steps.find(step => step.kind === "ai" && step.nodeId === focusRequest.nodeId);
    setInputOpen(!member);setSelected(member?.templateStepId ?? null); setAuxiliary(member ? null : focusRequest.nodeId); setTab("test");
    if (!member) setAuxiliaryOpen(true);
  }, [focusRequest, graph]);
  const choose = (id: string, nextTab: typeof tab = "artifacts") => {
    setInputOpen(false);userSelected.current = true; setAuxiliary(null); setSelected(id); setTab(nextTab);
  };
  const sidebarWidth = Math.max(limits.minimum, Math.min(limits.maximum, preferredWidth));
  const current = visibleRun?.steps.find(step => step.stepId === visibleRun.activeStepId);
  const currentStage = business?.stages.find(stage => stage.records.some(record => record.stepId === current?.stepId));
  const phase = submission === "submitting" ? "正在提交流程请求" : submission === "unknown" ? "提交结果未确认，需显式同 key 确认" : readError ? "流程状态读取中断，状态待确认" : visibleRun ? `${terminalLabel[visibleRun.status]}${currentStage && current ? ` · ${currentStage.title} · ${internalActionLabel(current.templateStepId)}` : ""}` : flowId ? "正在读取所选记录…" : "尚未运行流程";
  const editorStep = visibleRun?.steps.find(step => step.templateStepId === "ai:activity-editor" && step.nodeId === "activity-editor" && step.kind === "ai" && step.startedAt !== null && (step.status === "succeeded" || step.status === "failed"));
  const editorSourceAvailable = visibleRun?.flowKind === "adaptive-activity" && (visibleRun.status === "succeeded" || visibleRun.status === "failed") && !!editorStep;
  const preparedInputMatches = preparedEditor && flowKind === "adaptive-activity" && startNodeId === "activity-editor" && contextSource === "custom" && contextText === preparedEditor.contextText && !historyEnabled && continuationMode === preparedEditor.continuationMode;
  const newTopicBlocked = busy || !!isRunning(inflight) || !!isRunning(visibleRun) || !!submission || reading || !!readError || !enabled || (!!flowId && !visibleRun);
  const newTopic = () => {
    if (busyRef.current || newTopicBlocked) return;
    setInputOpen(true);setSourceCourseId(undefined);setSourceMode("new");setFrozenSource(null);
    setFlowKind("adaptive-activity"); setStartNodeId("course-contract"); setContextSource("simple");
    setHistoryEnabled(false); setContinuationMode("first-slot-only"); setPreparedEditor(null);
    setSettingsOpen(false); setFlowSettingsOpen(false); setError(null); setNotice(null);
    previewGeneration.current++; setPreview(null); setNewTopicFocusRequest(previous => previous + 1);
  };
  const failedStep = visibleRun?.error?.stepId ? visibleRun.steps.find(step => step.stepId === visibleRun.error?.stepId) : visibleRun?.steps.find(step => step.status === "failed");
  const upcoming = submission === "unknown" && intent.current ? intent.current : { flowKind, startNodeId };
  const viewingDifferentScope = visibleRun && (visibleRun.flowKind !== upcoming.flowKind || visibleRun.startNodeId !== upcoming.startNodeId);
  const parse = (text: string, label: string): unknown => { try { return JSON.parse(text); } catch { throw new Error(`${label}必须是有效 JSON，请修正后重试。`); } };
  const input = (): FlowPreviewInput => {
    if (!working) throw new Error("处理配置尚未载入");
    if(sourceMode==="existing"){
      if(!frozenSource||flowKind!=="adaptive-activity"||startNodeId!=="activity-plan"||contextSource!=="custom"||historyEnabled||continuationMode!=="first-slot-only"||contextText!==JSON.stringify(frozenSource.startContext,null,2))throw new Error("请重新准备所选课程；起点或输入已变更。");
      return {flowKind,startNodeId,promptBundle:structuredClone(promptBundle),transferBundle:structuredClone(working),contextSource:"custom",startContext:structuredClone(frozenSource.startContext),sourceRef:frozenSource.sourceRef,continuationMode};
    }
    if (contextSource === "simple" && !canUseSimple) throw new Error("一句课程需求仅用于课程设计起点；请选择示例或完整自定义上下文。");
    if (contextSource === "simple" && !userBrief.trim()) throw new Error("请先写一句你想学习的课程需求，再预览或运行。");
    const startContext = contextSource === "simple" ? { courseId: "workbench-user-course", draftRevision: 0, seed: { seed: userBrief, references: [], source: "user" } } : contextSource === "custom" ? parse(contextText, "起始输入") : undefined;
    return { flowKind, startNodeId, promptBundle: structuredClone(promptBundle), transferBundle: structuredClone(working), contextSource: contextSource === "simple" ? "custom" : contextSource, ...(contextSource !== "example" ? { startContext } : {}), ...(historyEnabled ? { seedHistory: parse(historyText, "显式教学摘要") as FlowStartInput["seedHistory"] } : {}), continuationMode };
  };
  const action = async (operation: () => Promise<void>) => {
    if (busyRef.current) return; busyRef.current = true; setBusy(true); setError(null); setNotice(null);
    try { await operation(); } catch (cause) { if (mounted.current) setError(message(cause)); } finally { if (mounted.current) setBusy(false); busyRef.current = false; }
  };
    const adopt = (value: FlowWorkspace, submittedWorking: string) => {
    if (!mounted.current) return;
    setWorkspace(value);
    setWorking(current => JSON.stringify(current) === submittedWorking ? structuredClone((value.draft ?? value.active).bundle) : current);
  };
  const close = () => { if (auxiliary) region.current?.closest(".flow-run-panel")?.querySelector<HTMLButtonElement>(`[data-aux-node="${auxiliary}"]`)?.focus(); else if (selectedStage) region.current?.querySelector<HTMLButtonElement>(`[data-business-stage="${selectedStage.id}"]`)?.focus(); setSelected(null); setAuxiliary(null); };
  const prepareEditor = async () => {
    if (!editorSourceAvailable || !visibleRun || !editorStep || busyRef.current || submission || readError || reading || !enabled) return;
    const source = visibleRun, step = editorStep, signature = formSignature, submittedGeneration = submissionGeneration.current;
    await action(async () => {
      const controller = new AbortController(), token = ++editorPreparation.current.generation;
      editorPreparation.current.controller = controller;
      const stillCurrent = () => mounted.current && !controller.signal.aborted && token === editorPreparation.current.generation &&
        flowTarget.current === source.flowId && latestForm.current === signature && submissionGeneration.current === submittedGeneration;
      try {
        const detail = await client.step(source.flowId, step.stepId, controller.signal);
        if (!stillCurrent()) return;
        if (detail.flowId !== source.flowId || detail.stepId !== step.stepId || detail.record.stepId !== step.stepId ||
          detail.record.templateStepId !== step.templateStepId || detail.record.nodeId !== "activity-editor" || detail.record.kind !== "ai" || detail.record.startedAt === null ||
          (detail.record.status !== "succeeded" && detail.record.status !== "failed")) throw new Error("教学编辑步骤身份或执行状态不匹配，未更改起始输入。");
        if (!hasEditorInput(detail.input)) throw new Error("本次教学编辑输入缺少完整 originalRequest / draft 结构，未更改起始输入。");
        const actualText = JSON.stringify(detail.input, null, 2);
        setSourceMode("new");setFrozenSource(null);
        setFlowKind("adaptive-activity"); setStartNodeId("activity-editor"); setContextSource("custom"); setContextText(actualText);
        setHistoryEnabled(false); setContinuationMode(source.selections.continuationMode); setSettingsOpen(false);
        setPreparedEditor({ flowId: source.flowId, contextText: actualText, continuationMode: source.selections.continuationMode });
        setNotice("已准备本次实际教学编辑输入；请点击运行流程试跑开始新的后半段试跑。");
      } catch (cause) { if (stillCurrent()) throw cause; }
      finally { if (token === editorPreparation.current.generation) editorPreparation.current.controller = null; }
    });
  };
  const start = async () => {
    if (busyRef.current) return;
    await action(async () => {
      const payload = submission === "unknown" && intent.current ? intent.current : { ...input(), clientRequestId: crypto.randomUUID() };
      intent.current = payload;
      const token = ++submissionGeneration.current;
      setInputOpen(false); setSettingsOpen(false); setRun(null); setReadError(null); setSubmission("submitting");
      mergeSearch(next => { next.delete("flowId"); });
      try {
        const result = await client.start(structuredClone(payload));
        if (!mounted.current || token !== submissionGeneration.current) return;
        intent.current = null; setSubmission(null); setInflight(result); setLibraryRefresh(v=>v+1);
        if(!flowTarget.current||flowTarget.current===result.flowId){setRun(result);mergeSearch(next=>next.set("flowId",result.flowId));}
      } catch (cause) {
        if (!mounted.current || token !== submissionGeneration.current) return;
        const rejected = cause instanceof ApiError && cause.status >= 400 && cause.status < 500 && cause.status !== 408;
        setSubmission(rejected ? null : "unknown"); if (rejected) intent.current = null;
        throw cause;
      }
    });
  };
  if (!workspace || !working || !graph) return <p role="status">{error ?? "正在读取流程配置…"}</p>;
  return <section className="flow-run-panel" aria-label="流程试跑工作区" onKeyDown={event => { if(event.key==="Escape"&&inputOpen){event.preventDefault();setInputOpen(false);inputTrigger.current?.focus();} else if (event.key === "Escape" && (selected || auxiliary)) { event.preventDefault(); close(); } }}>
      <div className="flow-unified-toolbar" role="group" aria-label="下一次流程运行"><button type="button" className="button secondary" aria-expanded={libraryOpen} onClick={()=>setLibraryOpen(v=>!v)}>记录与课程</button><button ref={inputTrigger} type="button" className="button secondary" aria-expanded={inputOpen} onClick={()=>setInputOpen(true)}>编辑下次输入</button><strong>{submission === "unknown" ? "确认原提交" : "下一次运行"} · {scopeLabel(upcoming.flowKind)} · 起点：{businessNodeLabel(upcoming.startNodeId)}</strong><button type="button" className="button" disabled={busy || isRunning(inflight) || (submission!=="unknown"&&(isRunning(visibleRun)||!!readError)) || (!workspace.provider.configured && submission !== "unknown")} onClick={() => void start()}>{submission === "unknown" ? "确认本次流程提交（同 key 原输入）" : "运行流程试跑"}</button><button type="button" className="button flow-new-topic" disabled={newTopicBlocked} onClick={newTopic}>新主题</button><span className="muted">本次仅试跑，未发布</span></div>
    <div className="workbench-viewing-bar"><span>正在查看</span><code>{flowId?`记录：${flowId}`:"尚无执行记录"}</code>{inflight&&inflight.flowId!==flowId&&<><button className="button secondary" onClick={()=>{setInputOpen(false);mergeSearch(next=>next.set("flowId",inflight.flowId));}}>返回本次运行记录</button><span>{terminalLabel[inflight.status]}</span></>}{inflightError&&<button className="button secondary" onClick={()=>setInflightRetry(v=>v+1)}>运行记录读取中断 · 重读</button>}</div>
    <div className="workbench-input-overlay" hidden={!inputOpen} role={inputOpen?"dialog":undefined} aria-label="下次创作输入"><header><h2>下次创作输入</h2><button type="button" className="button secondary" onClick={()=>{setInputOpen(false);inputTrigger.current?.focus();}}>完成输入 · 返回画布</button></header><div className="flow-controls">
      <label className="flow-source-choice">创作来源<select value={sourceMode} disabled={newTopicBlocked} onChange={event=>{setSourceMode(event.target.value as "new"|"existing");setFrozenSource(null);if(event.target.value==="new")newTopic();}}><option value="new">新课程需求</option><option value="existing">基于已有课程</option></select></label>
      {sourceMode==="existing"&&<WorkbenchCourseSourcePicker initialCourseId={sourceCourseId} client={candidateClient} disabled={newTopicBlocked} onPrepared={value=>{setFrozenSource(value);if(!value)return;setFlowKind("adaptive-activity");setStartNodeId("activity-plan");setContextSource("custom");setContextText(JSON.stringify(value.startContext,null,2));setHistoryEnabled(false);setContinuationMode("first-slot-only");setPreparedEditor(null);setWorking(current=>{if(!current)return current;const next=structuredClone(current);next.steps["version-select"].safeOps=[{op:"select-version",selector:{kind:"id",value:value.source.blueprintId}}];next.steps["slot-select"].safeOps=[{op:"select-slot",selector:{kind:"index",value:0}}];return next;});}}/>}
      {sourceMode==="new" && canUseSimple && contextSource === "simple" && <div className="flow-user-entry"><div className="flow-user-entry-heading"><h3>①填写课程需求</h3><p>②运行 → ③点节点查看结果</p></div><label className="flow-user-brief">你想学什么<textarea ref={briefInput} rows={2} value={userBrief} placeholder="例如：我想从零学习一个主题，请循序渐进地教我。" onChange={event => setUserBrief(event.target.value)}/></label></div>}

      {viewingDifferentScope && <p className="muted">正在查看的本次记录：{scopeLabel(visibleRun.flowKind)} · 起点：{businessNodeLabel(visibleRun.startNodeId)}。画布保持该冻结记录；运行按钮使用上方下一次输入。</p>}
      {submission === "unknown" && (flowKind !== upcoming.flowKind || startNodeId !== upcoming.startNodeId) && <p className="muted">确认沿用原 key 与冻结原输入；当前设置仅用于之后的新运行。</p>}
      {canUseSimple && contextSource === "simple" && <p className="muted">生成课程设计与大纲、目标版本的活动路线及首个活动定稿；不会一次生成全部活动，也不会自动发布。</p>}
      <details className="flow-settings" open={flowSettingsOpen} onToggle={event => setFlowSettingsOpen(event.currentTarget.open)}><summary>流程设置与高级输入 · {businessNodeLabel(startNodeId)} · {contextSource === "simple" ? "你的课程需求" : contextSource === "example" ? "示例输入" : "自定义输入"}{dirty ? " · 处理配置有未保存修改" : ""}</summary>
      <div className="flow-control-fields">
        <label>流程分支<select value={flowKind} onChange={event => { const kind = event.target.value as FlowKind; userSelected.current = true; setFlowKind(kind); setStartNodeId(workspace.allowedStarts[kind][0]!); if (contextSource === "simple" && kind !== "adaptive-activity") setContextSource("example"); setSelected(null); setAuxiliary(null); }}><option value="adaptive-activity">逐活动生成（仅当前活动）</option><option value="compat-version">整版生成（兼容）</option></select></label>
        <label>流程起点<select value={startNodeId} onChange={event => { const next = event.target.value as PromptNodeId; setStartNodeId(next); if (contextSource === "simple" && next !== "course-contract") setContextSource("example"); }}>{workspace.allowedStarts[flowKind].map(node => <option key={node} value={node}>{businessNodeLabel(node)}</option>)}</select></label>
        <label>流程输入来源<select value={contextSource} onChange={event => { const source = event.target.value as "simple" | "example" | "custom"; setContextSource(source); if (source === "custom") setSettingsOpen(true); }}>{canUseSimple && <option value="simple">一句课程需求</option>}<option value="example">原创流程示例</option><option value="custom">完整自定义 JSON</option></select></label>
        <div className="prompt-actions flow-start-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => void action(async () => { const payload = input(), signature = formSignature, token = ++previewGeneration.current; const result = await client.preview(payload); if (mounted.current && token === previewGeneration.current && latestForm.current === signature && result.flowKind === payload.flowKind && result.startNodeId === payload.startNodeId) { setPreview(result); setSettingsOpen(true); } })}>预览流程范围（0 AI）</button>
</div>
      </div>
      <p className="flow-working-caption">下一次运行冻结当前编辑提示词与处理配置 · 处理 working：{dirty ? "有未保存修改" : "与保存内容一致"}{preview ? ` · 已预览 AI 预算：${preview.minAICalls}–${preview.maxAICalls} 次` : ""}</p>
      <details className="flow-advanced-inputs" open={settingsOpen} onToggle={event => setSettingsOpen(event.currentTarget.open)}><summary>高级输入与预览结果</summary><div className="flow-advanced-scroll">
      <p className="muted">{contextSource === "example" ? "前置结构来自示例，不是本次 AI 上游结果。" : "前置结构来自用户提供。"} 学习证据未知；没有读取正式作答历史。</p>
      <label>后续槽策略<select value={continuationMode} onChange={event => setContinuationMode(event.target.value as FlowStartInput["continuationMode"])}><option value="first-slot-only">仅首槽</option><option value="independent-seed">孤立生成后槽；前置学习未发生</option></select></label>
      {contextSource === "custom" && <label>流程自定义起始 JSON<textarea value={contextText} onChange={event => setContextText(event.target.value)}/></label>}
      <details><summary>可选显式教学摘要 / 历史</summary><label><input type="checkbox" checked={historyEnabled} onChange={event => setHistoryEnabled(event.target.checked)}/>使用用户明确提供的摘要（不表示完成或掌握）</label>{historyEnabled && <label>显式教学摘要 JSON<textarea value={historyText} onChange={event => setHistoryText(event.target.value)}/></label>}</details>
      <details><summary>版本 / 槽选择器（实际处理配置）</summary><p>索引默认 0；ID 与数量以实际上游产物为准，越界由服务端真实失败。</p>{workspace.safeOps.filter(item => (item.op === "select-version" || item.op === "select-slot") && graph.steps.some(step => step.templateStepId === item.templateStepId)).map(item => <button type="button" className="button secondary" key={item.templateStepId} onClick={() => { choose(item.templateStepId, "config"); }}>编辑 {item.op === "select-version" ? "版本" : "槽"}选择器</button>)}</details>
      {!workspace.provider.configured && <p>AI 服务未配置，可预览和编辑；已有流程仍可 GET 回看。</p>}
      {submission === "unknown" && intent.current && <FlowJson title="未确认的原 key 与冻结原输入" value={intent.current}/>}
      {preview && <section aria-label="流程范围预览"><p>本起点最少 {preview.minAICalls} 次，最多 {preview.maxAICalls} 次 AI 调用。</p><p>版本总数：{preview.versionCount ?? "待实际大纲输出"} · 槽总数：{preview.slotCount ?? "待实际计划输出"}</p><p>prompt hash：<code>{preview.promptHash}</code> · transfer hash：<code>{preview.transferHash}</code></p>{preview.warnings.map((warning, i) => <p role="note" key={i}>{warning}</p>)}<FlowJson title="完整已校验起始 seed" value={preview.startContext}/><FlowJson title="真实 seed 处理结果（缺来源为 deferred）" value={preview.processedSeed}/><FlowJson title="预览实际选择器与来源" value={preview.selections}/>{preview.contextSource === "example" && <button type="button" className="button secondary" onClick={() => { setContextText(JSON.stringify(preview.startContext, null, 2)); setContextSource("custom"); }}>复制示例为自定义输入</button>}</section>}
      </div></details>
      </details>
      <details className="flow-auxiliary" open={auxiliaryOpen} onToggle={event => setAuxiliaryOpen(event.currentTarget.open)}><summary>辅助提示词节点</summary><div className="prompt-actions">{promptNodes?.map(node => <button type="button" className="button secondary" key={node.id} data-aux-node={node.id} onClick={() => { userSelected.current = true; setSelected(null); setAuxiliary(node.id); setTab("prompts"); }}>{node.title}</button>)}</div></details>
    </div></div>
    <div className="workbench-run-notices">
    {error && <p role="alert" className="error-panel">{error}</p>}{notice && <p role="status">{notice}</p>}
    <div className="flow-phase"><span role="status" aria-live="polite" aria-atomic="true">{phase}</span>{visibleRun && <><PromptFlowElapsed label="流程总耗时" startedAt={visibleRun.startedAt} duration={visibleRun.durationMilliseconds} active={enabled && isRunning(visibleRun) && !readError && !reading} unconfirmed={!!isRunning(visibleRun) && (!enabled || !!readError || reading)}/><span>已调用 {visibleRun.actualAICalls} / 最多 {visibleRun.maxAICalls}</span></>}
      {flowId && <button type="button" className="button secondary" disabled={reading} onClick={() => { setReading(true); setReadAttempt(previous => previous + 1); }}>重新读取流程状态（GET）</button>}
      {visibleRun && isRunning(visibleRun) && client.cancel && <button type="button" className="button secondary" disabled={busy} onClick={() => void action(async () => {
        const target=visibleRun.flowId;const result=await client.cancel!(target);
        if(flowTarget.current===target){setRun(result);setNotice(result.status==='interrupted'&&result.error?.code==='FLOW_CANCELLED'?"流程已取消；保留已执行记录，不自动重试。":`流程已结束：${terminalLabel[result.status]}。`);}
      })}>取消当前流程</button>}
    </div>{readError && <p role="alert">{readError}</p>}
    {current?.streamProgress && <AIStreamProgressView progress={current.streamProgress}/>}
    {visibleRun?.flowKind==="adaptive-activity"&&visibleRun.status==="succeeded"&&visibleRun.steps.some(step=>step.templateStepId==="activity-final-gate"&&step.status==="succeeded")&&<div className="flow-preview-actions"><Link className="button" to={"/author/prompts/flows/"+encodeURIComponent(visibleRun.flowId)+"/preview"}>预览学习效果</Link><Link className="button secondary" to={"/author/prompts/flows/"+encodeURIComponent(visibleRun.flowId)+"/preview?view=course"}>查看课程预览</Link><span className="muted">采用本次实际定稿 · 预览试答不计入进度</span></div>}
    {editorSourceAvailable && <button type="button" className="button secondary" disabled={busy || !!submission || !!readError || reading || !enabled} onClick={() => void prepareEditor()}>从本次教学编辑继续试跑</button>}
    {busy && editorPreparation.current.controller && <p role="status">正在读取本次教学编辑实际输入（GET）…</p>}
    {preparedInputMatches && <p role="note" className="muted">准备来源：{preparedEditor.flowId} · 沿用本次实际原请求与草稿，不叠加高级手写摘要覆盖；前置阶段为沿用输入，未重新调用。后半段使用当前编辑配置；仍需点击运行，旧记录保持原样。</p>}
    {visibleRun?.error && <section role="alert" aria-label="流程失败原因" className="flow-failure"><p>{visibleRun.error.code}：{visibleRun.error.message}</p>{failedStep ? <button type="button" className="button secondary" onClick={() => choose(failedStep.templateStepId, "artifacts")}>查看失败步骤</button> : <p className="muted">无法定位对应步骤：{visibleRun.error.stepId ?? "未记录步骤标识"}</p>}</section>}
    {visibleRun && <details className="flow-evidence-drawer"><summary>本次记录与冻结配置</summary><div className="flow-evidence-scroll">
      <details className="flow-run-summary"><summary>本次冻结快照、选择与局部门</summary><p>flow：<code>{visibleRun.flowId}</code> · {visibleRun.flowKind === "compat-version" ? "兼容整版生成" : "单 Activity"} · {visibleRun.contextSource === "example" ? "示例前置" : "用户前置"}</p><p>冻结 prompt hash：<code>{visibleRun.promptHash}</code> · 冻结 transfer hash：<code>{visibleRun.transferHash}</code></p><p>execution hash：<code>{visibleRun.executionHash}</code> · 模型：{visibleRun.model ?? "未记录"}</p><p>后续 working 编辑只用于下一次运行；本次快照保持冻结。</p><FlowJson title="实际版本 / 槽 / 来源" value={visibleRun.selections}/><p>局部门：{visibleRun.validation.scope} · 结构 {visibleRun.validation.structural} · 确定性 {visibleRun.validation.deterministic} · semantic {visibleRun.validation.semantic}</p><p>单 Activity / 未核验已发布历史；未作完整教学质量验收。</p>{visibleRun.error && <p role="alert">{visibleRun.error.code}：{visibleRun.error.message}</p>}{visibleRun.validation.issues.map((issue, i) => <p role="note" key={i}>{issue}</p>)}<FlowJson title="完整最终门结果与版本 / 检查时间" value={visibleRun.validation}/></details>
      <details className="flow-step-trace"><summary>本次完整流程轨迹 · 快速处理也可回看</summary>{business?.stages.map(stage => <details key={stage.id}><summary>{stage.title}</summary><ol>{stage.records.map(step => <li key={step.stepId}><button type="button" onClick={() => { choose(step.templateStepId); }}>{internalActionLabel(step.templateStepId)} · {flowStatusLabel[step.status]}</button>{step.reason && <span>{step.reason}</span>}</li>)}</ol></details>)}</details>
    </div></details>}
    {visibleRun&&<WorkbenchPublications flowId={visibleRun.flowId} client={libraryClient} refresh={libraryRefresh}/>}
    {trialSummary}
    </div><div className={`workbench-main ${libraryOpen?"with-library":""}`}>
    {libraryOpen&&<aside className="workbench-library-panel"><header><strong>记录与课程</strong><button className="button secondary" onClick={()=>setLibraryOpen(false)}>收起</button></header><WorkbenchLibrary client={libraryClient} candidateClient={candidateClient} selectedFlowId={flowId??undefined} refresh={libraryRefresh} onSelectFlow={id=>{setInputOpen(false);setSelected(null);setAuxiliary(null);mergeSearch(next=>next.set("flowId",id));}} onChooseCourse={course=>{setSourceCourseId(course);setFrozenSource(null);setSourceMode("existing");setInputOpen(true);}}/></aside>}
    <div ref={region} className={`prompt-canvas-workspace flow-canvas-workspace ${template || auxiliary ? "has-sidebar" : ""}`} style={{ "--prompt-sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
      <PromptFlowExecutionCanvas steps={graph.steps} edges={graph.edges} run={visibleRun} readInterrupted={!enabled || !!readError || reading} selected={selected} onSelect={id => choose(id)} trialStatus={trialStatus}/>
      {(template || auxiliary) && <aside ref={sidebar} className="prompt-node-sidebar" aria-label="流程步骤侧栏"><PromptSidebarResizeHandle width={sidebarWidth} minimum={limits.minimum} maximum={limits.maximum} onResize={setPreferredWidth}/>
        <header className="prompt-sidebar-header"><h2>{auxiliary ? promptDescription?.title ?? auxiliary : selectedStage?.title}</h2><button type="button" className="button secondary" aria-label="关闭流程步骤详情" onClick={close}>关闭 ×</button></header>
        <div className="prompt-sidebar-tabs" role="group" aria-label="流程步骤分区"><button type="button" aria-pressed={tab === "artifacts"} onClick={() => setTab("artifacts")}>输入与输出</button><button type="button" aria-pressed={tab === "prompts"} onClick={() => setTab("prompts")}>提示词</button><button type="button" aria-pressed={tab === "test"} onClick={() => setTab("test")}>测试效果</button></div>
        <div className="prompt-sidebar-scroll">
          <p>{selectedStage?.description}</p>
          {tab === "prompts" && (promptNodeId && renderPrompt ? renderPrompt(promptNodeId) : <p>此阶段没有 AI 提示词；只整理与检查本次结果，可在高级详情查看处理规则。</p>)}
          {tab === "test" && (promptNodeId && renderTest ? renderTest(promptNodeId) : <p>此阶段没有独立 AI 试跑；整理和检查职责见高级详情。</p>)}
          {(tab === "artifacts" || tab === "config" || tab === "trace") && <>
          {tab === "artifacts" && (visibleRun && record ? <PromptFlowStepDetails client={client} flowId={visibleRun.flowId} step={record} readInterrupted={!enabled || !!readError || reading || visibleRun.status === "interrupted"}/> : visibleRun ? <p>尚无本次执行产物。</p> : <section aria-label="节点输入与输出说明"><h3>输入来源</h3><p>{promptDescription?.inputSources.join("；") ?? template?.inputDescription}</p><h3>输出用途</h3><p>{promptDescription?.outputDescription ?? template?.outputDescription}</p><p className="muted">示例说明 · 不是本次执行产物；尚未执行。</p>{promptDescription && <FlowJson title="明确标记的示例上下文" value={promptDescription.exampleContext}/>}</section>)}
          <details className="flow-node-advanced" open={tab === "config" || tab === "trace"}><summary>高级节点详情与处理配置</summary>
          <details className="flow-stage-internals"><summary>内部处理与检查（{selectedStage?.members.length}）</summary><div className="flow-internal-actions">{selectedStage?.members.map(member => { const actual = selectedStage.records.find(item => item.templateStepId === member.templateStepId); return <button type="button" key={member.templateStepId} aria-pressed={selected === member.templateStepId} onClick={() => choose(member.templateStepId, "config")}>{internalActionLabel(member.templateStepId)} · {actual ? flowStatusLabel[actual.status] : "未执行"}{member.readonly ? "" : " · 可配置"}</button>; })}</div></details>
          {template && <><h3 className="flow-current-action">{internalActionLabel(template.templateStepId)}</h3>
          <details className="flow-json"><summary>高级步骤标识</summary><p>技术模板：<code>{template.templateStepId}</code></p>{record && <p>真实执行步骤：<code>{record.stepId}</code></p>}</details>
          <div className="prompt-actions"><button type="button" className="button secondary" onClick={() => setTab("config")}>配置与规则</button><button type="button" className="button secondary" onClick={() => setTab("trace")}>运行记录</button></div>
          {(tab === "config" || tab === "artifacts") && <><p>{flowKindLabel[template.kind]} · {template.readonly ? "只读代码保护" : "受限 working 配置"}</p><p>输入：{template.inputDescription}</p><p>输出：{template.outputDescription}</p>{!template.readonly && Object.hasOwn(working.steps, template.templateStepId) && <PromptFlowTransferEditor id={template.templateStepId as TransferTemplateId} workspace={workspace} bundle={working} onChange={setWorking} client={client}/>}</>}
          {tab === "trace" && (visibleRun && record ? <><FlowJson title="本次实际步骤记录" value={record}/><FlowJson title="此步骤真实 transitions" value={visibleRun.transitions.filter(item => item.fromStepId === record.stepId || item.toStepId === record.stepId)}/></> : <p>尚无运行记录。</p>)}
          </>}
          <hr/><section aria-label="处理配置状态"><h3>处理中间配置</h3><p>Working：{dirty ? "有未保存修改" : "与保存内容一致"}</p><p>active：<code>{workspace.active.revisionId}</code> · <code>{workspace.active.transferHash}</code></p><p>saved draft：<code>{workspace.draft?.revisionId ?? "暂无"}</code></p><div className="prompt-actions">
            <button type="button" className="button" disabled={busy || !dirty} onClick={() => void action(async () => { const submittedWorking = JSON.stringify(working); adopt(await client.saveDraft({ expectedDraftRevisionId: workspace.draft?.revisionId ?? null, bundle: structuredClone(working) }), submittedWorking); setNotice("处理草稿已保存，尚未启用。"); })}>保存处理草稿</button>
            <button type="button" className="button secondary" disabled={busy || dirty || !workspace.draft || workspace.draft.revisionId === workspace.active.revisionId} onClick={() => void action(async () => { if (!workspace.draft) return; const submittedWorking = JSON.stringify(working); adopt(await client.activate({ expectedDraftRevisionId: workspace.draft.revisionId, expectedActiveRevisionId: workspace.active.revisionId }), submittedWorking); setNotice("处理草稿已启用，仅用于后续新流程。"); })}>启用处理草稿</button>
            <button type="button" className="button secondary" disabled={busy || !dirty} onClick={() => setWorking(structuredClone(saved!))}>撤销处理修改</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => void action(async () => { const value = await client.workspace(); if (mounted.current) { setWorkspace(value); setNotice("已读取处理配置状态，保留 working 修改。"); } })}>重读处理配置（保留编辑）</button>
          </div><details><summary>处理配置历史恢复</summary><label>处理恢复来源<select value={restoreId} disabled={busy || dirty} onChange={event => setRestoreId(event.target.value)}>{workspace.history.map(item => <option key={item.revisionId} value={item.revisionId}>{item.revisionId} · {item.transferHash}</option>)}</select></label><button type="button" className="button secondary" disabled={busy || dirty} onClick={() => void action(async () => { const submittedWorking = JSON.stringify(working); adopt(await client.restore({ expectedDraftRevisionId: workspace.draft?.revisionId ?? null, revisionId: restoreId }), submittedWorking); setNotice("已恢复处理草稿，尚未启用。"); })}>恢复处理为草稿</button></details></section>
          </details></>}
        </div>
      </aside>}
    </div></div>
  </section>;
}
import {AIStreamProgressView} from './AIStreamProgressView.js';
