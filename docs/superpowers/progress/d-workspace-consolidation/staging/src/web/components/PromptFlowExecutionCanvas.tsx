import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import type { FlowEdgeTemplate, FlowRun, FlowStepTemplate, StepStatus } from "../../shared/prompt-flow-contracts.js";
import { businessStageStatusLabel, internalActionLabel, projectBusinessFlow } from "./prompt-flow-business.js";
import type { PromptTrialStatus } from "./PromptTrialProgress.js";

export const flowStatusLabel: Record<StepStatus, string> = { pending: "待执行", running: "执行中", succeeded: "已执行", failed: "失败", skipped: "跳过", seeded: "前置输入" };
export const flowKindLabel = { ai: "AI", process: "结构处理", condition: "条件", gate: "质量门" };
type View = { x: number; y: number; zoom: number };
const clampZoom = (zoom: number) => Math.max(0.12, Math.min(2, zoom));

/** Registry order lays out the camera; execution truth comes exclusively from the run. */
export function PromptFlowExecutionCanvas({ steps, edges, run, selected, onSelect, readInterrupted = false, trialStatus }: {
  steps: FlowStepTemplate[]; edges: FlowEdgeTemplate[]; run: FlowRun | null;
  selected: string | null; onSelect: (templateStepId: string) => void; readInterrupted?: boolean; trialStatus?: PromptTrialStatus | null;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 0.5 });
  const [followCurrent, setFollowCurrent] = useState(true);
  const drag = useRef<{ id: number; x: number; y: number; view: View } | null>(null);
  const pointer = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const marker = useId();
  const business = projectBusinessFlow(steps, edges, run);
  const width = Math.min(4, business.stages.length) * 290 + 40, height = Math.ceil(business.stages.length / 4) * 164 + 16;
  const positions = new Map(business.stages.map((stage, index) => { const row = Math.floor(index / 4), column = row % 2 === 0 ? index % 4 : 3 - index % 4; return [stage.id, { x: 35 + column * 290, y: 16 + row * 164 }]; }));
  const dimensions = () => ({ width: viewport.current?.getBoundingClientRect().width || 900, height: viewport.current?.getBoundingClientRect().height || 600 });
  const fit = () => { setFollowCurrent(false); const size = dimensions(), zoom = clampZoom(Math.min((size.width - 40) / width, (size.height - 40) / height)); setView({ x: (size.width - width * zoom) / 2, y: (size.height - height * zoom) / 2, zoom }); };
  const cursorId = run?.activeStepId ?? run?.error?.stepId ??
    (run?.status === "interrupted" ? [...run.steps].reverse().find(step => step.startedAt !== null)?.stepId : null);
  const cursor = run?.steps.find(step => step.stepId === cursorId);
  const cursorStage = business.stages.find(stage => stage.records.some(record => record.stepId === cursorId));
  const centerCurrent = () => {
    const position = cursorStage ? positions.get(cursorStage.id) : null;
    if (!position) return;
    const size = dimensions();
    setView(previous => { const zoom = Math.max(0.65, previous.zoom); return { zoom, x: size.width / 2 - (position.x + 130) * zoom, y: size.height / 2 - (position.y + 66) * zoom }; });
  };
  const layoutKey = business.stages.map(stage => stage.id).join("|");
  useEffect(() => { const size = dimensions(); setView({ x: 16, y: 16, zoom: Math.max(0.6, Math.min(1, (size.width - 32) / width, (size.height - 32) / height)) }); }, [layoutKey]);
  useEffect(() => { if (followCurrent && !readInterrupted) centerCurrent(); }, [layoutKey, run?.flowId, cursorId, followCurrent, readInterrupted]);
  useEffect(() => {
    if (!followCurrent || readInterrupted || !viewport.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => centerCurrent());
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, [layoutKey, run?.flowId, cursorId, followCurrent, readInterrupted]);
  const zoomAt = (factor: number, x: number, y: number) => setView(previous => { const zoom = clampZoom(previous.zoom * factor); return { zoom, x: x - (x - previous.x) * zoom / previous.zoom, y: y - (y - previous.y) * zoom / previous.zoom }; });
  useEffect(() => { const element = viewport.current; if (!element) return; const wheel = (event: WheelEvent) => { event.preventDefault(); setFollowCurrent(false); const rect = element.getBoundingClientRect(); zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top); }; element.addEventListener("wheel", wheel, { passive: false }); return () => element.removeEventListener("wheel", wheel); }, []);
  const endPan = (event: PointerEvent<HTMLDivElement>) => { if (drag.current?.id !== event.pointerId) return; drag.current = null; if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); };
  const active = !readInterrupted && (run?.status === "running" || run?.status === "queued");
  return <div className="prompt-canvas-shell flow-execution-canvas">
    <div className="prompt-canvas-toolbar" role="toolbar" aria-label="流程画布视角工具">
      <button type="button" aria-label="放大流程画布" onClick={() => { setFollowCurrent(false); const size = dimensions(); zoomAt(1.2, size.width / 2, size.height / 2); }}>+</button>
      <button type="button" aria-label="缩小流程画布" onClick={() => { setFollowCurrent(false); const size = dimensions(); zoomAt(1 / 1.2, size.width / 2, size.height / 2); }}>−</button>
      <output aria-label="流程画布缩放比例">{Math.round(view.zoom * 100)}%</output><button type="button" onClick={fit}>适应流程全图</button>
      <button type="button" onClick={() => { setFollowCurrent(false); const size = dimensions(); setView(previous => ({ ...previous, x: (size.width - width * previous.zoom) / 2, y: (size.height - height * previous.zoom) / 2 })); }}>居中流程画布</button>
      <button type="button" disabled={!cursor} onClick={centerCurrent}>定位当前步骤</button>
      <label className="flow-follow-control"><input type="checkbox" checked={followCurrent} onChange={event => setFollowCurrent(event.target.checked)}/>跟随当前步骤</label>
    </div>
    <div ref={viewport} role="region" aria-label="流程执行无限画布" className="prompt-canvas-viewport" tabIndex={0}
      onPointerDown={event => { if (event.button !== 0 || (event.target as Element).closest("button")) return; event.preventDefault(); setFollowCurrent(false); drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view }; event.currentTarget.setPointerCapture?.(event.pointerId); }}
      onPointerMove={event => { const current = drag.current; if (current?.id === event.pointerId) setView({ ...current.view, x: current.view.x + event.clientX - current.x, y: current.view.y + event.clientY - current.y }); }} onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={event => { if (event.target !== event.currentTarget) return; const offset = { ArrowLeft: [50, 0], ArrowRight: [-50, 0], ArrowUp: [0, 50], ArrowDown: [0, -50] }[event.key]; if (offset) { event.preventDefault(); setFollowCurrent(false); setView(previous => ({ ...previous, x: previous.x + offset[0]!, y: previous.y + offset[1]! })); } if (event.key === "0") { event.preventDefault(); fit(); } }}>
      <div className="prompt-canvas-layer flow-canvas-layer" data-testid="flow-canvas-layer" data-pan-x={view.x} data-pan-y={view.y} data-zoom={view.zoom} style={{ width, height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        <svg className="prompt-canvas-edges flow-canvas-edges" width={width} height={height} aria-label="业务阶段执行关系"><defs><marker id={marker} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="currentColor"/></marker></defs>
          {business.edges.map(edge => { const from = positions.get(edge.from), to = positions.get(edge.to); if (!from || !to) return null; const rowChange = from.y !== to.y, reverse = from.x > to.x; const x1 = from.x + (rowChange ? 130 : reverse ? 0 : 260), y1 = from.y + (rowChange ? 132 : 66), x2 = to.x + (rowChange ? 130 : reverse ? 260 : 0), y2 = to.y + (rowChange ? 0 : 66), midpoint = (x1 + x2) / 2; const skipped = business.stages.find(stage => stage.id === edge.to)?.status === "skipped"; return <path key={`${edge.from}:${edge.to}`} data-flow-edge={edge.templateEdgeIds.join('|')} data-handoff-count={edge.transitions.length} className={`${active && edge.active ? "flow-edge-active" : ""} ${skipped ? "flow-edge-skipped" : ""}`} d={rowChange ? `M${x1},${y1} L${x2},${y2}` : `M${x1},${y1} C${midpoint},${y1} ${midpoint},${y2} ${x2},${y2}`} markerEnd={`url(#${marker})`}/>; })}
        </svg>
        {business.stages.map((stage, index) => { const position = positions.get(stage.id)!, selectedMember = stage.members.some(member => member.templateStepId === selected), currentAction = stage.records.find(record => record.templateStepId === stage.preferredTemplateId), independent = trialStatus && stage.members.some(member => member.kind === "ai" && member.nodeId === trialStatus.nodeId) ? trialStatus : null; return <button key={stage.id} type="button" data-business-stage={stage.id} data-flow-template={selectedMember ? selected : stage.preferredTemplateId} data-flow-step={currentAction?.stepId} data-step-status={stage.status} data-independent-trial-phase={independent?.phase} className={`prompt-canvas-node flow-canvas-node flow-business-node ${active && stage.active ? "flow-node-active" : ""}`} aria-label={stage.title} aria-pressed={selectedMember} style={{ left: position.x, top: position.y, width: 260, height: 132 }}
          onPointerDown={event => { pointer.current = { x: event.clientX, y: event.clientY, dragged: false }; }} onPointerMove={event => { if (pointer.current && Math.hypot(event.clientX - pointer.current.x, event.clientY - pointer.current.y) > 5) pointer.current.dragged = true; }} onKeyDown={() => { pointer.current = null; }} onClick={() => { if (pointer.current?.dragged) { pointer.current = null; return; } pointer.current = null; onSelect(stage.preferredTemplateId); }}>
          <span>{index + 1} · {stage.id === 'activity-draft' && stage.status === 'succeeded' ? '初稿已生成' : businessStageStatusLabel[stage.status]}{stage.seeded ? ` · ${stage.source === 'example' ? '示例' : '用户'}前置，学习证据未知` : ''}</span><strong>{stage.title}</strong><small>{stage.description}</small><small>{currentAction && (stage.active || stage.status === 'failed' || stage.status === 'interrupted') ? internalActionLabel(currentAction.templateStepId) : `${stage.members.length} 项内部动作 · 点击查看`}{stage.records.some(record => record.issues.length > 0) ? ' · 有检查提示' : ''}</small>
          {independent && <span className="prompt-node-trial-badge">{independent.active && <span className="prompt-trial-spinner" aria-hidden="true"/>}独立试跑 · {independent.label}</span>}
        </button>; })}
      </div>
    </div><p className="prompt-canvas-hint">拖动平移 · 滚轮缩放 · 点击业务阶段查看内部处理 · 方向键平移，0 适应全图</p>
  </div>;
}
