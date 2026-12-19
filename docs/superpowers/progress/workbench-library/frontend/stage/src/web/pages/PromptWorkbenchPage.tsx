import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { PromptBundle, PromptNodeId, PromptPreview, PromptPreviewInput, PromptTrial, PromptTrialInput, PromptWorkspace } from "../../shared/prompt-contracts.js";
import { PromptTrialProgress, acceptedTrialStatus, type PromptTrialStatus } from "../components/PromptTrialProgress.js";
import { ApiError } from "../api/authoring-client.js";

import { PromptFlowRunPanel } from "../components/PromptFlowRunPanel.js";
import { PromptReadableValue } from "../components/PromptReadableValue.js";
import { PromptConfigPreviewDialog } from "../components/PromptConfigPreviewDialog.js";
import type { PromptFlowClient } from "../api/prompt-flow-client.js";
import { createPromptClient, type PromptClient } from "../api/prompt-client.js";

function signature(bundle: PromptBundle): string {
  return JSON.stringify([bundle.baseProfile, bundle.requestLayout ?? "legacy", Object.keys(bundle.texts).sort().map(key => [key, bundle.texts[key]])]);
}
const contextLabel = (source: "example" | "custom") => source === "example" ? "示例上下文" : "自定义上下文";
function TextPanel({ title, text }: { title: string; text: string }) {
  return <section className="prompt-text-panel"><h3>{title}</h3><pre>{text}</pre></section>;
}

export function PromptWorkbenchPage({ client: suppliedClient, flowClient }: { client?: PromptClient; flowClient?: PromptFlowClient }) {
  const [client] = useState(() => suppliedClient ?? createPromptClient());
  const [workspace, setWorkspace] = useState<PromptWorkspace | null>(null);
  const [working, setWorking] = useState<PromptBundle | null>(null);
  const [selected, setSelected] = useState<PromptNodeId | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ nodeId: PromptNodeId; serial: number; onlyIfIdle?: boolean } | null>(null);
  const restoredTrial = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [restoreRevisionId, setRestoreRevisionId] = useState("builtin-default");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [customContext, setCustomContext] = useState(false);
  const [contextText, setContextText] = useState("{}");
  const [preview, setPreview] = useState<PromptPreview | null>(null);
  const previewGeneration = useRef(0);
  useEffect(() => { previewGeneration.current += 1; setPreview(null); }, [selected]);
  const [trial, setTrial] = useState<PromptTrial | null>(null);
  const [submission, setSubmission] = useState<{ nodeId: PromptNodeId; startedAt: number; phase: "submitting" | "unconfirmed" | "rejected" } | null>(null);
  const [submittedAt, setSubmittedAt] = useState<number | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const [readingStatus, setReadingStatus] = useState(false);
  const trialGeneration = useRef(0);
  const [search, setSearch] = useSearchParams();
  const latestSearch = useRef(search); latestSearch.current = search;
  const pageMounted = useRef(true);
  useEffect(() => { pageMounted.current = true; return () => { pageMounted.current = false; trialGeneration.current++; }; }, []);
  const mergeSearch = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(latestSearch.current);
    change(next); latestSearch.current = next;
    setSearch(next, { replace: true });
    return next;
  };
  const trialId = search.get("trialId");
  const lastTrialIntent = useRef<{ signature: string; input: PromptTrialInput } | null>(null);
  useEffect(() => {
    let cancelled = false;
    client.workspace().then(result => {
      if (!cancelled) { setWorkspace(result); setWorking(structuredClone((result.draft ?? result.active).bundle)); }
    }).catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "无法读取提示词配置"); });
    return () => { cancelled = true; };
  }, [client]);
  useEffect(() => {
    if (!trialId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const generation = trialGeneration.current;
    const poll = async () => {
      try {
        const result = await client.getTrial(trialId);
        if (cancelled || generation !== trialGeneration.current) return;
        if (result.trialId !== trialId) throw new Error("试跑身份不匹配");
        setPollError(null); setReadingStatus(false); setSubmission(null);
        receiveTrial(result);
        if (restoredTrial.current !== result.trialId) { restoredTrial.current = result.trialId; setFocusRequest(previous => ({ nodeId: result.nodeId, serial: (previous?.serial ?? 0) + 1, onlyIfIdle: true })); }
        if (result.status === "queued" || result.status === "running") timer = setTimeout(() => { void poll(); }, 1000);
      } catch (cause) { if (!cancelled && generation === trialGeneration.current) { setReadingStatus(false); setPollError(cause instanceof Error ? cause.message : "无法读取试跑记录"); } }
    };
    void poll();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [client, trialId, readAttempt]);
  const saved = workspace ? (workspace.draft ?? workspace.active).bundle : null;
  const workingSource = working && workspace ? signature(working) === signature(workspace.active.bundle) ? "当前生效" : workspace.draft && signature(working) === signature(workspace.draft.bundle) ? "已保存未启用草稿" : "未保存编辑" : "未载入";
  const dirty = working !== null && saved !== null && signature(working) !== signature(saved);
  const trialRunning = trial?.status === "queued" || trial?.status === "running";
  const trialStatus: PromptTrialStatus | null = submission ? { nodeId: submission.nodeId, phase: submission.phase, label: submission.phase === "submitting" ? "正在提交请求" : submission.phase === "unconfirmed" ? "提交结果未确认" : "提交失败", tone: submission.phase === "submitting" ? "busy" : submission.phase === "unconfirmed" ? "warning" : "error", active: submission.phase === "submitting", startedAt: submission.startedAt, durationMilliseconds: null } : trial ? acceptedTrialStatus(trial, submittedAt) : null;
  const visibleStatus = pollError && trialStatus ? { ...trialStatus, active: false, phase: "read-interrupted", tone: "warning" as const, label: readingStatus ? "正在重新读取试跑状态" : "状态读取中断，生成状态待确认", durationMilliseconds: null } : trialStatus;
  const trialButtonLabel = submission?.phase === "submitting" ? "正在提交请求…" : submission?.phase === "unconfirmed" ? "确认本次提交结果（同一请求）" : trialRunning ? "本次试跑正在生成…" : "真实试跑当前节点（1次AI调用）";
  const [nodeTrials, setNodeTrials] = useState<Partial<Record<PromptNodeId, PromptTrial>>>({});
  const [previousTrials, setPreviousTrials] = useState<Partial<Record<PromptNodeId, PromptTrial>>>({});
  const lastTerminal = useRef<Partial<Record<PromptNodeId, PromptTrial>>>({});
  const receiveTrial = (value: PromptTrial) => {
    setTrial(value); setNodeTrials(previous => ({ ...previous, [value.nodeId]: value }));
    if (value.status === "succeeded" || value.status === "failed") lastTerminal.current[value.nodeId] = structuredClone(value);
  };
  const previewSignature = JSON.stringify([selected, working, customContext, contextText]);
  const latestPreviewSignature = useRef(previewSignature); latestPreviewSignature.current = previewSignature;
  useEffect(() => { previewGeneration.current++; setPreview(null); }, [previewSignature]);
  const run = async (operation: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(null); setNotice(null);
    try { await operation(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "操作失败"); }
    finally { busyRef.current = false; setBusy(false); }
  };
  const input = (): PromptPreviewInput => {
    if (!working || !selected) throw new Error("请先选择节点");
    if (!customContext) return { nodeId: selected, bundle: structuredClone(working) };
    let context: unknown;
    try { context = JSON.parse(contextText); } catch { throw new Error("自定义上下文不是有效 JSON，请修正后再预览或试跑。"); }
    return { nodeId: selected, bundle: structuredClone(working), context };
  };
  const adopt = (result: PromptWorkspace) => {
    setWorkspace(result); setWorking(structuredClone((result.draft ?? result.active).bundle)); setPreview(null);
  };
  const renderPrompt = (nodeId: PromptNodeId) => {
    const node = workspace?.nodes.find(item => item.id === nodeId);
    if (!node || !workspace || !working) return null;
    return <section aria-label="节点提示词">
          <p>{node.purpose}</p>
          <details><summary>节点概要与固定约束</summary><dl><dt>触发条件</dt><dd>{node.condition}</dd><dt>输入来源</dt><dd>{node.inputSources.join("；")}</dd><dt>输出</dt><dd>{node.outputDescription}</dd><dt>重试策略</dt><dd>{node.retryDescription}</dd></dl></details>
          <h3>提示词片段</h3>
          <p className="muted">仅可编辑指导片段；身份、输出结构、调用条件及评分规则保持代码约束。</p>
          {workspace.parts.filter(part => part.nodeIds.includes(node.id)).map(part => <section className="prompt-part" key={part.key}>
            {part.editable ? <label>{part.title}<textarea disabled={busy} value={working.texts[part.key] ?? ""} onChange={event => { setWorking({ ...working, texts: { ...working.texts, [part.key]: event.target.value } }); setPreview(null); }} /></label> : <details><summary>{part.title}（只读保护段）</summary><TextPanel title="保护内容" text={working.texts[part.key] ?? ""} /></details>}
            <details><summary>片段变量与影响范围</summary><p className="muted">片段：<code>{part.key}</code> · 变量：{part.variables.join("、") || "无"} · 影响节点：{part.nodeIds.join("、")}</p></details>
          </section>)}
          </section>;
  };
  const renderTest = (nodeId: PromptNodeId) => {
    const node = workspace?.nodes.find(item => item.id === nodeId);
    if (!node || !workspace || !working) return null;
    const nodeTrial = nodeTrials[nodeId], previousTrial = previousTrials[nodeId];
    const nodeStatus = visibleStatus?.nodeId === nodeId ? visibleStatus : nodeTrial ? acceptedTrialStatus(nodeTrial, null) : null;
    return <section aria-label="独立节点测试">
          <h3>上下文与实际请求</h3>
          <label><input type="checkbox" checked={customContext} onChange={event => { setCustomContext(event.target.checked); setPreview(null); }} />使用自定义 JSON 上下文</label>
          {customContext ? <label>自定义上下文<textarea value={contextText} onChange={event => { setContextText(event.target.value); setPreview(null); }} /></label> : <><p>示例上下文 · 原创固定演示，前置结果来自示例，不代表正式课程。</p><details><summary>查看所选节点示例</summary><pre>{JSON.stringify(node.exampleContext, null, 2)}</pre></details></>}
          <div className="prompt-actions">
            <button className="button secondary" disabled={busy} onClick={() => void run(async () => { const payload = input(); const generation = ++previewGeneration.current, form = latestPreviewSignature.current;
              const result = await client.preview(payload);
              if (pageMounted.current && generation === previewGeneration.current && form === latestPreviewSignature.current && result.nodeId === payload.nodeId) setPreview(result); })}>预览实际请求</button>
            <button className={`button prompt-trial-submit ${submission?.phase === "submitting" || trialRunning ? "is-running" : ""}`} disabled={busy || trialRunning || !!pollError || !workspace.provider.configured || (submission?.phase === "unconfirmed" && submission.nodeId !== node.id)} onClick={() => void run(async () => {
              const payload = submission?.phase === "unconfirmed" && lastTrialIntent.current ? lastTrialIntent.current.input : input(); const requestSignature = JSON.stringify(payload);
              if (submission?.phase !== "unconfirmed") lastTrialIntent.current = { signature: requestSignature, input: { ...payload, clientRequestId: crypto.randomUUID() } };
              const intent = lastTrialIntent.current;
              if (!intent) throw new Error("未找到本次试跑请求，请重新选择节点。");
              if (submission?.phase !== "unconfirmed") {
                setPreviousTrials(previous => ({ ...previous, [payload.nodeId]: lastTerminal.current[payload.nodeId] ? structuredClone(lastTerminal.current[payload.nodeId]) : undefined }));
                setNodeTrials(previous => { const next = { ...previous }; delete next[payload.nodeId]; return next; });
              }
              const startedAt = submission?.phase === "unconfirmed" ? submission.startedAt : Date.now();
              const generation = ++trialGeneration.current; setSubmittedAt(startedAt); setTrial(null); setPollError(null); setSubmission({ nodeId: payload.nodeId, startedAt, phase: "submitting" });
              mergeSearch(next => { next.delete("trialId"); });
              try {
                const result = await client.startTrial(intent.input);
                if (!pageMounted.current || generation !== trialGeneration.current) return;
                if (result.nodeId !== payload.nodeId) throw new Error("试跑节点身份不匹配");
                lastTrialIntent.current = null; setSubmission(null); receiveTrial(result);
                restoredTrial.current = result.trialId;
                mergeSearch(next => { next.set("trialId", result.trialId); });
              } catch (cause) {
                if (!pageMounted.current || generation !== trialGeneration.current) return;
                setSubmission({ nodeId: payload.nodeId, startedAt, phase: cause instanceof ApiError && cause.status >= 400 && cause.status < 500 && cause.status !== 408 ? "rejected" : "unconfirmed" });
                throw cause;
              }
            })}>{trialButtonLabel}</button>
          </div>
          <p className="muted">预览仅组装请求，不调用 AI。真实试跑使用{workspace.provider.model ?? "未配置模型"}，独立保存结果，不修改课程；仅节点试跑，未作完整教学验收。</p>
          {!workspace.provider.configured && <p>AI 服务未配置，可编辑和预览；真实试跑不可用。</p>}
          {preview && preview.nodeId === node.id && <section aria-label="实际请求预览"><h3>实际请求预览</h3><p>{contextLabel(preview.contextSource)} </p><details><summary>预览请求身份</summary><p>bundle hash：<code>{preview.bundleHash}</code></p></details>{preview.warnings.map((warning, index) => <p role="note" key={index}>{warning}</p>)}<TextPanel title="System" text={preview.request.system} /><TextPanel title="User" text={preview.request.user} />{preview.request.providerThinking !== undefined && <p>providerThinking：{String(preview.request.providerThinking)}</p>}</section>}
          {nodeStatus && <section className="prompt-trial" aria-label="节点试跑结果"><h2>节点试跑结果</h2><PromptTrialProgress status={nodeStatus} />
            {nodeTrial && <><p>上下文：{contextLabel(nodeTrial.contextSource)} · 模型：{nodeTrial.model ?? "未记录"}</p>{nodeTrial.error && <p role="alert">{nodeTrial.error}</p>}{nodeTrial.validation.issues.map((issue,index)=><p key={index}>{issue}</p>)}
              {nodeTrial.rawResponse !== null && <><section aria-label="本次测试效果"><h3>本次测试效果</h3><PromptReadableValue value={nodeTrial.parsedOutput ?? nodeTrial.rawResponse}/></section><details><summary>AI 原始响应</summary><TextPanel title="完整 AI 原始响应" text={nodeTrial.rawResponse}/></details></>}
              <details><summary>试跑记录与校验信息</summary><p>trial：<code>{nodeTrial.trialId}</code></p><p>bundle hash：<code>{nodeTrial.bundleHash}</code></p><p>request hash：<code>{nodeTrial.requestHash}</code></p><p>response hash：<code>{nodeTrial.responseHash ?? "未返回"}</code></p><p>格式检查：{nodeTrial.validation.status}。仅节点试跑，未作完整教学验收。</p></details></>}
          </section>}

          {nodeTrial && previousTrial && (nodeTrial.bundleHash !== previousTrial.bundleHash || nodeTrial.requestHash !== previousTrial.requestHash || nodeTrial.contextSource !== previousTrial.contextSource) && <p role="note">本次与上次的配置或请求不同，不能归因于提示词修改本身。</p>}
          <section className="prompt-trial-comparison" aria-label="上次试跑"><h3>上次试跑</h3>
            <p className="muted">输入可能不同；这里只对照已观察到的请求与结果，未作完整教学质量评审。</p>
            {previousTrial ? <><PromptTrialProgress status={acceptedTrialStatus(previousTrial, null)}/><p>上下文：{contextLabel(previousTrial.contextSource)}</p>{previousTrial.error && <p role="alert">{previousTrial.error}</p>}{previousTrial.rawResponse !== null && <><PromptReadableValue value={previousTrial.parsedOutput ?? previousTrial.rawResponse}/><details><summary>上次 AI 原始响应</summary><TextPanel title="完整上次原始响应" text={previousTrial.rawResponse}/></details></>}<details><summary>上次试跑身份与校验</summary><p>{previousTrial.trialId} · 配置 hash：{previousTrial.bundleHash} · request hash：{previousTrial.requestHash}</p><pre>{JSON.stringify(previousTrial.validation, null, 2)}</pre></details></> : <p>暂无上次试跑；刷新后不补造历史，也不追加 AI 调用。</p>}
          </section></section>;
  };
  return <section className="prompt-workbench prompt-canvas-page prompt-unified-page">
    <h1>AI 提示词工作台</h1>
    {error && <p className="error-panel" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {!workspace || !working ? <p role="status">{error ? "配置尚未载入，请刷新重试。" : "正在读取提示词配置…"}</p> : <>
      <details className="prompt-unified-config" onKeyDown={event=>{if(event.key==="Escape"){event.currentTarget.open=false;event.currentTarget.querySelector<HTMLElement>("summary")?.focus();}}}><summary>配置 · {workingSource}</summary><section className="prompt-config-state prompt-config-compact" aria-label="配置状态"><button className="button secondary config-overlay-close" onClick={event=>{const details=event.currentTarget.closest("details");if(details){details.open=false;details.querySelector<HTMLElement>("summary")?.focus();}}}>关闭配置 · 返回画布</button>
        <p className="prompt-config-summary">当前编辑：{workingSource} · 基础配置：{working.baseProfile} · {dirty ? "有未保存修改" : "无未保存修改"} · 已保存草稿：{!workspace.draft ? "暂无" : workspace.draft.revisionId === workspace.active.revisionId ? "已启用" : "尚未启用"}</p>
        <div className="prompt-actions prompt-config-actions">
          <button className="button" disabled={busy || !dirty} onClick={() => void run(async () => {
            adopt(await client.saveDraft({ expectedDraftRevisionId: workspace.draft?.revisionId ?? null, bundle: working })); setNotice("草稿已保存，尚未启用。");
          })}>保存草稿</button>
          <button className="button" disabled={busy || dirty || !workspace.draft || workspace.draft.revisionId === workspace.active.revisionId} onClick={() => void run(async () => {
            if (!workspace.draft) return;
            adopt(await client.activate({ expectedDraftRevisionId: workspace.draft.revisionId, expectedActiveRevisionId: workspace.active.revisionId })); setNotice("已启用保存的草稿，后续新操作使用此配置。");
          })}>启用已保存草稿</button>
          <PromptConfigPreviewDialog working={working} active={workspace.active} draft={workspace.draft} dirty={dirty}/>
          <button className="button secondary" disabled={busy || !dirty} onClick={() => { setWorking(structuredClone(saved!)); setPreview(null); setNotice("已撤销本地未保存修改。"); }}>撤销本地修改</button>
        <details className="prompt-config-more"><summary>更多操作</summary><div className="prompt-config-more-content">
        <label>创作请求结构<select value={working.requestLayout ?? "legacy"} disabled={busy} onChange={event => { const next=structuredClone(working); if(event.target.value === "compact-v1")next.requestLayout="compact-v1";else delete next.requestLayout;setWorking(next);setPreview(null); }}><option value="legacy">原始兼容</option><option value="compact-v1">精简去重</option></select></label>
        <button className="button secondary" disabled={busy} onClick={() => void run(async () => { setWorkspace(await client.workspace()); setNotice("已重新载入配置状态，保留当前编辑内容。"); })}>重新载入状态</button>
        <label>恢复来源<select value={restoreRevisionId} onChange={event => setRestoreRevisionId(event.target.value)} disabled={busy || dirty}>{workspace.history.map(item => <option key={item.revisionId} value={item.revisionId}>{item.title} · {item.baseProfile}{item.createdAt ? ` · ${item.createdAt}` : item.builtin ? " · 内置" : ""}</option>)}</select></label>
        <button className="button secondary" disabled={busy || dirty} onClick={() => void run(async () => {
          adopt(await client.restore({ expectedDraftRevisionId: workspace.draft?.revisionId ?? null, revisionId: restoreRevisionId })); setNotice("已恢复为草稿，尚未启用。");
        })}>恢复为草稿</button>
        {dirty && <p className="muted">启用或恢复前，请先保存草稿或撤销本地修改。</p>}
        </div></details></div>
      </section></details>
      <div className="prompt-flow-mode-host"><PromptFlowRunPanel promptBundle={working} client={flowClient} updateSearch={mergeSearch}
        promptNodes={workspace.nodes} onPromptSelect={setSelected} renderPrompt={renderPrompt} renderTest={renderTest} focusRequest={focusRequest} trialStatus={visibleStatus}
        trialSummary={<>{visibleStatus && <div className="prompt-current-trial"><span>独立节点试跑：{workspace.nodes.find(item => item.id === visibleStatus.nodeId)?.title ?? visibleStatus.nodeId}</span><PromptTrialProgress status={visibleStatus}/><button className="button secondary" type="button" onClick={() => setFocusRequest(previous => ({nodeId:visibleStatus.nodeId,serial:(previous?.serial ?? 0)+1}))}>查看试跑</button></div>}
        {pollError && <p className="prompt-trial-read-error"><span>状态读取中断，生成状态待确认</span> · {pollError} <button type="button" className="button secondary" disabled={readingStatus} onClick={() => { setReadingStatus(true); setReadAttempt(previous => previous + 1); }}>重新读取试跑状态</button></p>}</>}/></div>
    </>}
  </section>;
}
