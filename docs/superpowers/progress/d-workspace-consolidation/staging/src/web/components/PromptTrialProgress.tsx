import { useEffect, useState } from "react";
import type { PromptNodeId, PromptTrial } from "../../shared/prompt-contracts.js";
export interface PromptTrialStatus {
  nodeId: PromptNodeId; phase: string; label: string; tone: "busy" | "success" | "warning" | "error";
  active: boolean; startedAt: number | null; durationMilliseconds: number | null;
}
export function acceptedTrialStatus(trial: PromptTrial, fallbackStart: number | null): PromptTrialStatus {
  const start = trial.startedAt ? Date.parse(trial.startedAt) : fallbackStart;
  if (trial.status === "queued") return { nodeId: trial.nodeId, phase: "queued", label: "等待开始", tone: "busy", active: true, startedAt: start, durationMilliseconds: null };
  if (trial.status === "running") return { nodeId: trial.nodeId, phase: "running", label: "AI 生成中，等待模型返回", tone: "busy", active: true, startedAt: start, durationMilliseconds: null };
  if (trial.status === "failed") return { nodeId: trial.nodeId, phase: "failed", label: "生成失败", tone: "error", active: false, startedAt: start, durationMilliseconds: trial.durationMilliseconds };
  const passed = trial.validation.status === "shape-passed";
  return { nodeId: trial.nodeId, phase: passed ? "succeeded" : "format-unverified", label: passed ? "已返回，格式检查通过" : trial.validation.status === "shape-failed" ? "已返回，格式未通过" : "已返回，尚未检查格式", tone: passed ? "success" : "warning", active: false, startedAt: start, durationMilliseconds: trial.durationMilliseconds };
}
/** Clock updates are not live-announced; only actual stage changes are announced. */
export function PromptTrialProgress({ status }: { status: PromptTrialStatus }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!status.active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status.active, status.startedAt]);
  const elapsed = status.active && status.startedAt !== null ? Math.max(0, now - status.startedAt) : status.durationMilliseconds;
  return <div className={`prompt-trial-progress prompt-trial-${status.tone}`}>
    <span className={status.active ? "prompt-trial-spinner" : "prompt-trial-marker"} aria-hidden="true">{status.active ? "" : status.tone === "success" ? "✓" : "!"}</span>
    <span role="status" aria-live="polite">{status.label}</span>
    <span role="timer" aria-live="off" aria-label="本次试跑耗时">{elapsed === null ? "耗时待确认" : `${status.active ? "已等待" : "耗时"} ${(elapsed / 1000).toFixed(status.active ? 1 : 2)} 秒`}</span>
  </div>;
}
