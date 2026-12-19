import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { TutorRequest, TutorThreadDTO } from "../../shared/tutor-contracts.js";
import { createTutorClient, type TutorClient } from "../api/tutor-client.js";
import { TeachingText } from "./TeachingFormula.js";

interface ActivityTutorProps { sessionId: string; activityId: string; sourceId: string; children: ReactNode; client?: TutorClient }
const defaultClient = createTutorClient();
const levelLabels = { hint: "第一步 · 一点提示", guide: "第二步 · 思路引导", explain: "第三步 · 逐步讲透" };

/** A keyed scope prevents in-flight reads/writes from appearing in a different activity. */
export function ActivityTutor(props: ActivityTutorProps) {
  return <TutorActivity key={`${props.sessionId}:${props.activityId}:${props.sourceId}`} {...props} />;
}

function TutorActivity({ sessionId, activityId, sourceId, children, client = defaultClient }: ActivityTutorProps) {
  const panelId = useId();
  const content = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const submitting = useRef(false);
  const readEpoch = useRef(0);
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<TutorThreadDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ question: "", quote: "" });
  const { question, quote } = draft;
  const [selected, setSelected] = useState("");
  const [showEarlier, setShowEarlier] = useState(false);
  const [uncertain, setUncertain] = useState<{ request: TutorRequest; key: string } | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const read = async () => {
    const epoch = readEpoch.current;
    setLoading(true); setError(null);
    try { const result = await client.get(sessionId, activityId, sourceId); if (mounted.current && epoch === readEpoch.current) setThread(result); }
    catch (cause) { if (mounted.current && epoch === readEpoch.current) setError(cause instanceof Error ? cause.message : "问答读取失败。"); }
    finally { if (mounted.current) setLoading(false); }
  };
  useEffect(() => {
    if (!open) return;
    let stale = false;
    const epoch = readEpoch.current;
    setLoading(true); setError(null);
    void client.get(sessionId, activityId, sourceId).then(result => { if (!stale && epoch === readEpoch.current) setThread(result); })
      .catch(cause => { if (!stale && epoch === readEpoch.current) setError(cause instanceof Error ? cause.message : "问答读取失败。"); })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [open, sessionId, activityId, sourceId, client]);

  const pending = thread?.turns.some(turn => turn.status === "pending") ?? false;
  useEffect(() => {
    if (!open || !pending || busy) return;
    let stale = false, reading = false;
    const timer = window.setInterval(() => {
      if (reading) return;
      reading = true;
      const epoch = readEpoch.current;
      void client.get(sessionId, activityId, sourceId).then(result => { if (!stale && epoch === readEpoch.current) { setThread(result); setError(null); } })
        .catch(() => { if (!stale && epoch === readEpoch.current) setError("暂时无法确认回答状态，将继续读取已保存记录。"); })
        .finally(() => { reading = false; });
    }, 1000);
    return () => { stale = true; window.clearInterval(timer); };
  }, [open, pending, busy, client, sessionId, activityId, sourceId]);

  const captureSelection = () => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !content.current?.contains(selection.anchorNode) || !content.current.contains(selection.focusNode)) return;
    const text = selection.toString().trim();
    if (text && text.length <= 1200) setSelected(text);
  };
  const acceptCommittedThread = (result: TutorThreadDTO) => {
    readEpoch.current++;
    setLoading(false);
    setThread(result);
  };
  const send = async (request: TutorRequest, key: string = crypto.randomUUID()) => {
    if (submitting.current || pending) return;
    readEpoch.current++;
    const submittedDraft = draft;
    const submittedSelection = selected;
    submitting.current = true; setBusy(true); setError(null); setUncertain(null);
    try {
      const result = await client.submit(sessionId, activityId, request, key);
      if (!mounted.current) return;
      acceptCommittedThread(result);
      if (request.kind === "question" && request.question === submittedDraft.question.trim() && (request.quote ?? "") === submittedDraft.quote.trim()) {
        setDraft(current => current.question === submittedDraft.question && current.quote === submittedDraft.quote ? { question: "", quote: "" } : current);
        setSelected(current => current === submittedSelection ? "" : current);
      }
    } catch (cause) {
      if (!mounted.current) return;
      setError(cause instanceof Error ? cause.message : "助教请求失败。");
      setUncertain({ request, key });
      // A POST may have committed even when its response was lost. Confirm by GET, never auto-resend.
      try { const result = await client.get(sessionId, activityId, sourceId); if (mounted.current) acceptCommittedThread(result); } catch { /* Keep explicit retry available. */ }
    } finally { submitting.current = false; if (mounted.current) setBusy(false); }
  };
  const disabled = loading || busy || pending || !thread?.available;
  const turns = thread?.turns ?? [];
  const last = turns.at(-1);
  const visible = showEarlier ? turns : turns.slice(-6);

  return <div className="activity-tutor-scope">
    <div ref={content} onMouseUp={captureSelection} onKeyUp={captureSelection}>{children}</div>
    <aside className={`activity-tutor${open ? " is-open" : ""}`} aria-label="本活动助教">
      <div className="tutor-heading">
        <button type="button" className="button secondary tutor-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>{open ? "收起助教" : "问助教"}</button>
        <span className="muted">先提示，再逐步讲透</span>
        {selected && <button type="button" className="button secondary" onClick={() => { setDraft(current => ({ ...current, quote: selected })); setOpen(true); setSelected(""); }}>引用所选内容提问</button>}
      </div>
      {open && <div id={panelId} className="tutor-panel">
        <p className="tutor-intro">围绕本活动问清楚，再继续练习。每个新问题先给提示；你准备好了，再往下讲。</p>
        {loading && <p role="status" className="muted">正在读取已保存的问答…</p>}
        {error && <div className="tutor-error" role="alert"><p>{error}</p><div className="tutor-actions">
          <button type="button" className="button secondary" disabled={busy || loading} onClick={() => void read()}>重新读取问答</button>
          {uncertain && <button type="button" className="button secondary" disabled={disabled} onClick={() => void send(uncertain.request, uncertain.key)}>重试这次请求</button>}
        </div></div>}
        {thread && !thread.available && <p className="muted" role="status">助教暂未连接 AI 服务，已保存的问答仍可回看。</p>}
        {turns.length > 6 && !showEarlier && <button type="button" className="button secondary" onClick={() => setShowEarlier(true)}>查看更早的问答（{turns.length - 6}）</button>}
        {turns.length > 0 && <ol className="tutor-conversation" aria-label="本活动问答记录">{visible.map(turn => <li key={turn.id}>
          <div className="tutor-question"><span className="tutor-speaker">我的问题</span><p>{turn.question}</p>{turn.quote && <blockquote>{turn.quote}</blockquote>}</div>
          <div className="tutor-reply"><span className="tutor-level">{turn.kind === "example" ? "换个例子 · " : ""}{levelLabels[turn.level]}</span>
            {turn.answer && <div className="tutor-answer"><TeachingText text={turn.answer} /></div>}
            {turn.status === "failed" && <div role="status"><p>{turn.error}</p><button type="button" className="button secondary" disabled={disabled} onClick={() => void send({ sourceId, kind: "retry", turnId: turn.id })}>重试这条回答</button></div>}
          </div>
        </li>)}</ol>}
        {(busy || pending) && <p className="tutor-wait" role="status">助教正在整理回答，你可以继续阅读本活动…</p>}
        {last?.status === "succeeded" && <div className="tutor-actions">
          {last.level !== "explain" && <button type="button" className="button secondary" disabled={disabled} onClick={() => void send({ sourceId, kind: "next", replyToTurnId: last.id })}>{last.level === "hint" ? "再提示一步" : "逐步讲透"}</button>}
          <button type="button" className="button secondary" disabled={disabled} onClick={() => void send({ sourceId, kind: "example", replyToTurnId: last.id })}>换个例子继续理解</button>
        </div>}
        <form className="tutor-composer" onSubmit={event => { event.preventDefault(); if (question.trim()) void send({ sourceId, kind: "question", question: question.trim(), quote: quote.trim() || undefined }); }}>
          <label>引用内容（可选）<textarea maxLength={1200} rows={2} value={quote} placeholder="选中正文后引用，或粘贴让你困惑的句子、公式" onChange={event => setDraft(current => ({ ...current, quote: event.target.value }))} /></label>
          <label>我的问题<textarea maxLength={1000} rows={3} value={question} placeholder="例如：为什么这里要用复利，而不是单利？" onChange={event => setDraft(current => ({ ...current, question: event.target.value }))} /></label>
          <div className="tutor-actions"><button type="submit" className="button" disabled={disabled || !question.trim()}>发送问题，先给提示</button>
            <button type="button" className="button secondary" disabled={disabled} onClick={() => void send({ sourceId, kind: "question", question: "请给我一个理解本活动的切入点和思考提示。", quote: quote.trim() || undefined })}>给点提示</button>
            <button type="button" className="button secondary" disabled={disabled} onClick={() => void send({ sourceId, kind: "question", question: "请换一个简单例子帮助我理解本活动，先给提示，让我试着想下去。", quote: quote.trim() || undefined })}>换个例子</button>
          </div>
        </form>
        <p className="tutor-footnote">问答按本活动保存；练习结果与学习证据以实际作答为准。</p>
      </div>}
    </aside>
  </div>;
}
