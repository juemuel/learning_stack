import { useEffect, useRef, useState } from "react";
import type { FlowProcessingResult, FlowTransferBundle, FlowWorkspace, SafeOp, TransferTemplateId } from "../../shared/prompt-flow-contracts.js";
import type { PromptFlowClient } from "../api/prompt-flow-client.js";
import { FlowJson } from "./PromptFlowStepDetails.js";

export function PromptFlowTransferEditor({ id, workspace, bundle, onChange, client }: { id: TransferTemplateId; workspace: FlowWorkspace; bundle: FlowTransferBundle; onChange: (bundle: FlowTransferBundle) => void; client: PromptFlowClient }) {
  const configuration = bundle.steps[id];
  const [inputSource, setInputSource] = useState<"example" | "custom">("example");
  const [inputText, setInputText] = useState("{}");
  const [result, setResult] = useState<FlowProcessingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const signature = JSON.stringify([id, bundle, inputSource, inputText]);
  const currentSignature = useRef(signature); currentSignature.current = signature;
  useEffect(() => { generation.current++; setResult(null); setError(null); setBusy(false); }, [signature]);
  useEffect(() => () => { generation.current++; }, []);
  const update = (index: number, op: SafeOp) => onChange({ ...bundle, steps: { ...bundle.steps, [id]: { ...configuration, safeOps: configuration.safeOps.map((value, i) => i === index ? op : value) } } });
  return <section aria-label="受限处理配置">
    <p>配置只作用于后续流程。操作顺序、类型、契约、身份和 gate 由代码保护。</p>
    <label>处理显示名称<input value={configuration.label} onChange={event => onChange({ ...bundle, steps: { ...bundle.steps, [id]: { ...configuration, label: event.target.value } } })}/></label>
    {configuration.safeOps.map((op, index) => {
      if (op.op === "map-field") {
        const allowlist = workspace.safeOps.find(item => item.templateStepId === id && item.op === op.op && item.target === op.target);
        const sources = allowlist?.sources ?? [];
        const selected = sources.findIndex(item => item.source === op.source && item.pointer === op.pointer);
        return <label key={index}>{op.target} 来源<select value={selected} onChange={event => { const source = sources[Number(event.target.value)]; if (source) update(index, { ...op, source: source.source, pointer: source.pointer }); }}>{sources.map((source, i) => <option key={i} value={i}>{source.source}{source.pointer} · {source.type}</option>)}</select></label>;
      }
      const title = op.op === "select-version" ? "版本" : "槽";
      return <div key={index}><label>{title}选择方式<select value={op.selector.kind} onChange={event => update(index, { ...op, selector: event.target.value === "index" ? { kind: "index", value: 0 } : { kind: "id", value: "" } })}><option value="index">索引（从 0 开始）</option><option value="id">实际 ID</option></select></label><label>{title}选择值<input type={op.selector.kind === "index" ? "number" : "text"} min={op.selector.kind === "index" ? 0 : undefined} step={op.selector.kind === "index" ? 1 : undefined} value={op.selector.value} onChange={event => update(index, { ...op, selector: op.selector.kind === "index" ? { kind: "index", value: Number(event.target.value) } : { kind: "id", value: event.target.value } })}/></label></div>;
    })}
    <FlowJson title="Working safeOps（只读结构）" value={configuration.safeOps}/>
    <label>此处理预览输入<select value={inputSource} onChange={event => setInputSource(event.target.value as "example" | "custom")}><option value="example">显式处理示例（非本次运行产物）</option><option value="custom">自定义处理输入</option></select></label>
    {inputSource === "custom" && <label>处理预览自定义 JSON<textarea value={inputText} onChange={event => setInputText(event.target.value)}/></label>}
    <button type="button" className="button secondary" disabled={busy} onClick={() => {
      const token = ++generation.current, intentSignature = signature;
      let input: unknown;
      if (inputSource === "custom") { try { input = JSON.parse(inputText); } catch { setError("处理输入必须是有效 JSON。"); return; } }
      setBusy(true); setError(null); setResult(null);
      void client.processingPreview({ templateStepId: id, transferBundle: structuredClone(bundle), inputSource, ...(inputSource === "custom" ? { input } : {}) }).then(value => { if (generation.current === token && currentSignature.current === intentSignature && value.templateStepId === id) setResult(value); }).catch((cause: unknown) => { if (generation.current === token && currentSignature.current === intentSignature) setError(cause instanceof Error ? cause.message : "处理预览失败"); }).finally(() => { if (generation.current === token && currentSignature.current === intentSignature) setBusy(false); });
    }}>预览此处理（0 AI）</button>
    {error && <p role="alert">{error}</p>}{result && <><p>{result.status === "computed" ? "已真实计算此处理" : "等待明确上游来源"}</p><FlowJson title="处理预览输入 / 输出 / hashes" value={result}/>{result.warnings.map((warning, i) => <p role="note" key={i}>{warning}</p>)}</>}
  </section>;
}
