import { useRef } from "react";

/** Changes only the editor width; pointer capture keeps dragging reliable outside the handle. */
export function PromptSidebarResizeHandle({ width, minimum, maximum, onResize }: {
  width: number; minimum: number; maximum: number; onResize: (width: number) => void;
}) {
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const resize = (requested: number) => onResize(Math.max(minimum, Math.min(maximum, requested)));
  return <div role="separator" tabIndex={0} aria-label="调整节点侧栏宽度" aria-orientation="vertical"
    aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={width} aria-valuetext={`${Math.round(width)} 像素`}
    className="prompt-sidebar-resize-handle" title="左右拖动调宽；方向键调整，Home 恢复默认"
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation(); event.currentTarget.focus();
      drag.current = { pointerId: event.pointerId, x: event.clientX, width };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }}
    onPointerMove={event => {
      const current = drag.current;
      if (current && current.pointerId === event.pointerId) resize(current.width + current.x - event.clientX);
    }}
    onPointerUp={event => {
      if (drag.current?.pointerId !== event.pointerId) return;
      drag.current = null;
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }}
    onPointerCancel={event => {
      drag.current = null;
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }}
    onLostPointerCapture={() => { drag.current = null; }}
    onKeyDown={event => {
      if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home") {
        event.preventDefault(); event.stopPropagation();
        resize(event.key === "Home" ? 420 : width + (event.key === "ArrowLeft" ? 24 : -24));
      }
    }} />;
}
