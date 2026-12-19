import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PromptTrialStatus } from "./PromptTrialProgress.js";
import type { PromptEdge, PromptNodeDescriptor, PromptNodeId } from "../../shared/prompt-contracts.js";

const positions: Record<PromptNodeId, { x: number; y: number }> = {
  "course-contract": { x: 60, y: 110 }, "learning-design": { x: 60, y: 330 },
  "course-outline": { x: 390, y: 110 }, "version-content": { x: 720, y: 40 },
  "activity-plan": { x: 720, y: 280 }, "activity-draft": { x: 1050, y: 280 },
  "activity-editor": { x: 1380, y: 280 }, "activity-assessment": { x: 1710, y: 280 },
  "answer-judge": { x: 1380, y: 510 }
};
const NODE_WIDTH = 240, NODE_HEIGHT = 124, WORLD_WIDTH = 2010, WORLD_HEIGHT = 690;
const boundedZoom = (zoom: number) => Math.max(0.1, Math.min(2, zoom));
type View = { x: number; y: number; zoom: number };

/** Fixed execution graph. Only the camera moves; no graph changes or API calls. */
export function PromptFlowCanvas({ nodes, edges, selected, disabled = false, trialStatus = null, onSelect }: {
  nodes: PromptNodeDescriptor[]; edges: PromptEdge[]; selected: PromptNodeId | null;
  disabled?: boolean; trialStatus?: PromptTrialStatus | null; onSelect: (nodeId: PromptNodeId) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 0.4 });
  const drag = useRef<{ id: number; x: number; y: number; start: View } | null>(null);
  const nodePointer = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const dimensions = () => {
    const rect = viewport.current?.getBoundingClientRect();
    return { width: rect?.width || 900, height: rect?.height || 600 };
  };
  const fit = () => {
    const { width, height } = dimensions();
    const zoom = boundedZoom(Math.min((width - 64) / WORLD_WIDTH, (height - 64) / WORLD_HEIGHT));
    setView({ x: (width - WORLD_WIDTH * zoom) / 2, y: (height - WORLD_HEIGHT * zoom) / 2, zoom });
  };
  useEffect(() => { fit(); }, []);
  const zoomAt = (factor: number, x: number, y: number) => setView(previous => {
    const zoom = boundedZoom(previous.zoom * factor);
    return { zoom, x: x - (x - previous.x) * zoom / previous.zoom, y: y - (y - previous.y) * zoom / previous.zoom };
  });
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  const beginPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("button")) return;
    event.preventDefault();
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: view };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return <div className="prompt-canvas-shell">
    <div className="prompt-canvas-toolbar" role="toolbar" aria-label="画布视角工具">
      <button type="button" aria-label="放大画布" onClick={() => { const size = dimensions(); zoomAt(1.2, size.width / 2, size.height / 2); }}>+</button>
      <button type="button" aria-label="缩小画布" onClick={() => { const size = dimensions(); zoomAt(1 / 1.2, size.width / 2, size.height / 2); }}>−</button>
      <output aria-label="画布缩放比例">{Math.round(view.zoom * 100)}%</output>
      <button type="button" onClick={fit}>适应全图</button>
      <button type="button" onClick={() => { const size = dimensions(); setView(previous => ({ ...previous, x: (size.width - WORLD_WIDTH * previous.zoom) / 2, y: (size.height - WORLD_HEIGHT * previous.zoom) / 2 })); }}>居中画布</button>
    </div>
    <div ref={viewport} role="region" aria-label="AI 提示词无限画布" className="prompt-canvas-viewport" tabIndex={0}
      onPointerDown={beginPan} onPointerMove={event => { const current = drag.current; if (current && current.id === event.pointerId) setView({ ...current.start, x: current.start.x + event.clientX - current.x, y: current.start.y + event.clientY - current.y }); }}
      onPointerUp={endPan} onPointerCancel={endPan}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return;
        const offset = { ArrowLeft: [50, 0], ArrowRight: [-50, 0], ArrowUp: [0, 50], ArrowDown: [0, -50] }[event.key];
        if (offset) { event.preventDefault(); setView(previous => ({ ...previous, x: previous.x + offset[0]!, y: previous.y + offset[1]! })); }
        if (event.key === "0") { event.preventDefault(); fit(); }
      }}>
      <div className="prompt-canvas-layer" data-testid="prompt-canvas-layer" data-pan-x={view.x} data-pan-y={view.y} data-zoom={view.zoom} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        <svg className="prompt-canvas-edges" width={WORLD_WIDTH} height={WORLD_HEIGHT} aria-label="固定流程关系">
          <defs><marker id="prompt-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill="currentColor" /></marker></defs>
          {edges.map((edge, index) => {
            const from = positions[edge.from], to = positions[edge.to];
            const x1 = from.x + NODE_WIDTH, y1 = from.y + NODE_HEIGHT / 2, x2 = to.x, y2 = to.y + NODE_HEIGHT / 2;
            const midpoint = (x1 + x2) / 2;
            return <g key={`${edge.from}-${edge.to}-${index}`}><path d={`M${x1},${y1} C${midpoint},${y1} ${midpoint},${y2} ${x2},${y2}`} markerEnd="url(#prompt-arrow)" /><text x={midpoint} y={(y1 + y2) / 2 - 12} textAnchor="middle"><title>{edge.condition}</title>{edge.condition.length > 17 ? `${edge.condition.slice(0, 17)}…` : edge.condition}</text></g>;
          })}
        </svg>
        <span className="prompt-canvas-lane" style={{ left: 60, top: 55 }}>课程设计</span>
        <span className="prompt-canvas-lane" style={{ left: 720, top: 235 }}>逐活动学习</span>
        <span className="prompt-canvas-lane" style={{ left: 1380, top: 465 }}>学习判定辅助</span>
        {nodes.map(node => <button key={node.id} type="button" className={`prompt-canvas-node ${trialStatus?.nodeId === node.id ? `prompt-node-trial-${trialStatus.tone}` : ""}`} data-trial-phase={trialStatus?.nodeId === node.id ? trialStatus.phase : undefined} data-prompt-node={node.id} aria-label={node.title} aria-pressed={selected === node.id} disabled={disabled} style={{ left: positions[node.id].x, top: positions[node.id].y, width: NODE_WIDTH, height: NODE_HEIGHT }}
          onPointerDown={event => { nodePointer.current = { x: event.clientX, y: event.clientY, dragged: false }; }}
          onPointerMove={event => { const point = nodePointer.current; if (point && Math.hypot(event.clientX - point.x, event.clientY - point.y) > 5) point.dragged = true; }}
          onKeyDown={() => { nodePointer.current = null; }}
          onClick={() => { if (nodePointer.current?.dragged) { nodePointer.current = null; return; } nodePointer.current = null; onSelect(node.id); }}>
          {trialStatus?.nodeId === node.id && <span className="prompt-node-trial-badge"><span className={trialStatus.active ? "prompt-trial-spinner" : ""} aria-hidden="true" />{trialStatus.label}</span>}<strong>{node.title}</strong><span>{node.purpose}</span><small>{node.condition}</small>
        </button>)}
      </div>
    </div>
    <p className="prompt-canvas-hint">拖动画布空白处平移 · 滚轮缩放 · 点击节点编辑 · 键盘方向键平移，0 适应全图</p>
  </div>;
}
