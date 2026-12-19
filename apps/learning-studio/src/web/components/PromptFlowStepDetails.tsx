import { useEffect, useRef, useState } from "react";
import type { FlowStepDetail, FlowStepRecord } from "../../shared/prompt-flow-contracts.js";
import type { PromptFlowClient } from "../api/prompt-flow-client.js";
import { flowKindLabel, flowStatusLabel } from "./PromptFlowExecutionCanvas.js";
import { PromptReadableValue } from "./PromptReadableValue.js";
import { PromptFlowElapsed } from "./PromptFlowElapsed.js";
import {AIStreamProgressView} from './AIStreamProgressView.js';

export function FlowJson({ title, value }: { title: string; value: unknown }) {
  return <details className="flow-json"><summary>{title}</summary><pre>{JSON.stringify(value, null, 2) ?? "无产物"}</pre></details>;
}
export function PromptFlowStepDetails({ client, flowId, step, readInterrupted = false }: { client: PromptFlowClient; flowId: string; step: FlowStepRecord; readInterrupted?: boolean }) {
  const [detail, setDetail] = useState<FlowStepDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const identity = `${flowId}:${step.stepId}`;
  const currentIdentity = useRef(identity); currentIdentity.current = identity;
  // artifactAvailable marks a completed output, not the earlier persisted input/request.
  const canRead = step.status !== "pending" && step.status !== "seeded" &&
    (step.status !== "skipped" || step.artifactAvailable);
  useEffect(() => {
    const token = ++generation.current, controller = new AbortController(); let cancelled = false;
    setDetail(null); setError(null);
    if (canRead) void client.step(flowId, step.stepId, controller.signal).then(result => {
      if (cancelled || generation.current !== token || currentIdentity.current !== identity) return;
      if (result.flowId !== flowId || result.stepId !== step.stepId || result.record.stepId !== step.stepId) { setError("步骤身份不匹配，已拒绝显示。"); return; }
      setDetail(result);
    }).catch((cause: unknown) => { if (!cancelled && generation.current === token && currentIdentity.current === identity) setError(cause instanceof Error ? cause.message : "读取步骤失败"); });
    return () => { cancelled = true; controller.abort(); };
  }, [client, flowId, step.stepId, canRead, step.status, step.inputHash, step.requestHash,
    step.callStarted, step.outputHash, step.responseHash, attempt]);
  const visible = detail?.flowId === flowId && detail.stepId === step.stepId ? detail : null;
  const output = visible?.output && typeof visible.output === "object" && !Array.isArray(visible.output) ? visible.output as Record<string, unknown> : null;
  const diagnostics = output?.diagnostics && typeof output.diagnostics === "object" ? output.diagnostics as Record<string, unknown> : null;
  const gate = visible?.gate && typeof visible.gate === "object" ? visible.gate as Record<string, unknown> : null;
  const draftDiagnostic = step.templateStepId === "draft-diagnostics";
  const needsRepair = draftDiagnostic && (diagnostics?.ok === false || gate?.ok === false);
  let readableOutput: unknown = output && "output" in output ? output.output : visible?.output;
  let derivedRaw = false;
  const rawForPreview = typeof readableOutput === "string" ? readableOutput : readableOutput === null ? visible?.raw : null;
  if (rawForPreview) {
    try { readableOutput = JSON.parse(rawForPreview); derivedRaw = true; } catch { /* Invalid raw remains available verbatim in advanced details. */ }
  }
  return <section aria-label="实际流程步骤详情">
    {(step.streamProgress??visible?.streamProgress)&&<AIStreamProgressView progress={(step.streamProgress??visible?.streamProgress)!}/>}
    <p>{flowKindLabel[step.kind]} · {flowStatusLabel[step.status]} · <PromptFlowElapsed label="本步骤耗时" startedAt={step.startedAt} duration={step.durationMilliseconds} active={step.status === "running" && !readInterrupted && !error} unconfirmed={step.status === "running" && (readInterrupted || !!error)}/></p>
    {step.reason && <p>{step.reason}</p>}{step.issues.map((issue, index) => <p role="note" key={index}>{issue}</p>)}
    {!canRead && <p>此步骤尚无已执行详情。{step.status === "seeded" ? "前置结构来自起始输入，未调用此 AI。" : ""}</p>}
    {error && <p role="alert">{error}</p>}{canRead && <button className="button secondary" type="button" onClick={() => setAttempt(previous => previous + 1)}>重新读取步骤（GET）</button>}
    {canRead && !visible && !error && <p role="status">读取已持久化步骤详情…</p>}
    {visible && <>
      {needsRepair && <p role="note" className="flow-warning">{typeof output?.warning === "string" ? output.warning : "发现问题，交编辑器修复；教材尚未合格"}。检查执行完成不代表教材合格。</p>}
      {!draftDiagnostic && gate?.ok === false && <p role="note" className="flow-warning">此质量门未通过；保留实际产物与问题，没有自动修改或重跑。</p>}
      {visible.outputHash === null && <p>尚无已完成输出；以下是已持久化的实际输入、请求或原文。</p>}
      <p className="muted">本次实际记录 · 输入与请求保持运行时冻结。</p>
      <section aria-label="本次实际输入"><h3>本次实际输入</h3><PromptReadableValue value={visible.input}/></section>
      {readableOutput !== null && readableOutput !== undefined && <section aria-label="本次实际输出"><h3>{derivedRaw ? "原始响应的可读摘要（派生预览，未经后续检查）" : "本次实际输出"}</h3>{["activity-normalize", "activity-final-gate"].includes(step.templateStepId) && <p className="muted">本次试跑教材 · 未发布 · 结构检查不代表完整教学质量验收。</p>}<PromptReadableValue key={identity} value={readableOutput}/></section>}
      <details className="flow-advanced-detail"><summary>高级执行详情</summary><p><code>{step.stepId}</code></p>
      <dl className="flow-hashes"><dt>input hash</dt><dd><code>{visible.inputHash}</code></dd><dt>output hash</dt><dd><code>{visible.outputHash ?? "未产生"}</code></dd><dt>request hash</dt><dd><code>{visible.requestHash ?? "无 AI 请求"}</code></dd><dt>response hash</dt><dd><code>{visible.responseHash ?? "无原始响应"}</code></dd></dl>
      <FlowJson title="实际处理输入" value={visible.input}/>
      <FlowJson title="实际步骤完整输出" value={visible.output}/>
      {output && "output" in output && <FlowJson title="实际映射输出" value={output.output}/>}
      {output && "changes" in output && <FlowJson title="映射来源、路径、值与 hash" value={output.changes}/>}
      {output && "requiredSources" in output && <FlowJson title="尚待上游来源" value={output.requiredSources}/>}
      {output && "warnings" in output && <FlowJson title="处理警告" value={output.warnings}/>}
      {visible.request && <FlowJson title="本次冻结生产请求" value={visible.request}/>}
      {visible.raw !== null && <details className="flow-json"><summary>AI 原始响应（原文）</summary><pre>{visible.raw}</pre></details>}
      <FlowJson title="实际 normalization 改动" value={visible.normalization}/><FlowJson title="实际 gate 结果" value={visible.gate}/>
      </details>
    </>}
  </section>;
}
