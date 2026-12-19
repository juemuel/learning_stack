import { useEffect, useState } from "react";

export function PromptFlowElapsed({ label, startedAt, duration, active, unconfirmed = false }: {
  label: string; startedAt: string | null; duration: number | null; active: boolean; unconfirmed?: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active || !startedAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, startedAt]);
  const started = startedAt ? Date.parse(startedAt) : NaN;
  const milliseconds = unconfirmed ? null : active && Number.isFinite(started) ? Math.max(0, now - started) : duration;
  const seconds = milliseconds === null ? "待确认" : `${active ? Math.floor(milliseconds / 1000) : Number((milliseconds / 1000).toFixed(3))} 秒`;
  return <span className="flow-elapsed" aria-live="off">{label}：{seconds}</span>;
}
