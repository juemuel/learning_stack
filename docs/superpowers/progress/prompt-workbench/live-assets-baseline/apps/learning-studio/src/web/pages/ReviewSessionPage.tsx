import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createReviewClient, type ReviewAttemptOutcomeDTO, type ReviewClient, type ReviewSessionViewDTO } from "../api/review-client.js";

type Phase =
  | { kind: "booting" }
  | { kind: "empty"; message: string }
  | { kind: "error"; message: string }
  | { kind: "active" }
  | { kind: "done" };

/** 会话幂等键按 (courseId, mode) 绑定浏览器会话：刷新恢复同一复习会话（同学习页惯例）。 */
function persistedKey(courseId: string, mode: string): string {
  const storageKey = `sd-review-key:${courseId}:${mode}`;
  const existing = window.sessionStorage.getItem(storageKey);
  if (existing !== null) return existing;
  const fresh = crypto.randomUUID();
  window.sessionStorage.setItem(storageKey, fresh);
  return fresh;
}

/**
 * 复习会话页（spec §7）：闭卷回忆形态——只呈现题目（无来源 Activity 正文），
 * 逐题作答、服务端判定、即时反馈；会话结束显示本次 pass/gap 汇总与下次复习时间。
 */
export function ReviewSessionPage({ client: clientProp }: { client?: ReviewClient }) {
  const { courseId = "", mode = "review" } = useParams();
  const sessionMode = mode === "wrong-answer" ? "wrong-answer" : "review";
  const [client] = useState(() => clientProp ?? createReviewClient());
  const [phase, setPhase] = useState<Phase>({ kind: "booting" });
  const [view, setView] = useState<ReviewSessionViewDTO | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, ReviewAttemptOutcomeDTO>>({});
  const [answer, setAnswer] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const created = await client.createSession(courseId, sessionMode, persistedKey(courseId, sessionMode));
        const loaded = await client.getSessionView(created.session.reviewSessionId);
        if (!stale) {
          setView(loaded);
          setPhase(loaded.session.endedAt !== null && loaded.session.items.every((item) => item.answered) ? { kind: "done" } : { kind: "active" });
        }
      } catch (error) {
        if (stale) return;
        if (error instanceof ApiError && error.code === "REVIEW_QUEUE_EMPTY") {
          setPhase({ kind: "empty", message: error.message });
          return;
        }
        setPhase({ kind: "error", message: error instanceof Error ? error.message : "加载失败" });
      }
    })();
    return () => {
      stale = true;
    };
  }, [courseId, sessionMode, client]);

  if (phase.kind === "booting") {
    return (
      <section className="review-session">
        <p className="muted" role="status">正在准备复习…</p>
      </section>
    );
  }
  if (phase.kind === "empty") {
    return (
      <section className="review-session">
        <h1>{sessionMode === "wrong-answer" ? "错题重练" : "到期复习"}</h1>
        <p className="muted">{phase.message}</p>
        <p>
          <Link className="button secondary" to={`/review/courses/${courseId}`}>
            返回复习页
          </Link>
        </p>
      </section>
    );
  }
  if (phase.kind === "error" || view === null) {
    return (
      <section className="review-session">
        <h1>复习</h1>
        <div className="error-panel" role="alert">
          <span>{phase.kind === "error" ? phase.message : "会话不可用"}</span>
          <button type="button" className="button secondary" onClick={() => window.location.reload()}>
            重试
          </button>
        </div>
      </section>
    );
  }

  const items = view.session.items;
  const currentIndex = items.findIndex((item) => !item.answered);
  const answeredCount = items.filter((item) => item.answered).length;

  // ---- 结束汇总：pass/gap 计数（outcomes 优先——最后一题无需 advance 同步）----
  if (phase.kind === "done" || currentIndex === -1) {
    const resultOf = (itemId: string, fallback: string | null) => outcomes[itemId]?.result ?? fallback;
    const pass = items.filter((item) => resultOf(item.itemId, item.result) === "pass").length;
    const gaps = items.filter((item) => resultOf(item.itemId, item.result) === "gap-found").length;
    return (
      <section className="review-session">
        <h1>本次复习完成</h1>
        <p className="page-meta">
          共 {items.length} 题：通过 {pass} · 发现缺口 {gaps}
        </p>
        <ul>
          {items.map((item) => (
            <li key={item.itemId}>
              {item.result === "pass" ? "✓" : "✗"} {item.questionId} —— 下次复习时间 {new Date(outcomes[item.itemId]?.nextReviewAt ?? view.session.endedAt ?? view.session.startedAt).toLocaleString("zh-CN")}
            </li>
          ))}
        </ul>
        <p>
          <Link className="button" to={`/review/courses/${courseId}`}>
            返回复习页
          </Link>
        </p>
      </section>
    );
  }

  // ---- 闭卷逐题作答 ----
  const entry = items[currentIndex];
  const question = view.questionItems !== undefined
    ? view.questionItems.find((item) => item.itemId === entry.itemId)?.question
    : view.questions.find((candidate) => candidate.id === entry.questionId);
  if (question === undefined) {
    return (
      <section className="review-session">
        <div className="error-panel" role="alert">
          <span>题目缺失：{entry.questionId}</span>
        </div>
      </section>
    );
  }
  const outcome = outcomes[entry.itemId];
  const isLast = currentIndex === items.length - 1;

  const submit = async (payload: unknown, selfAssessment: "pass" | "gap-found" | null): Promise<void> => {
    if (busy || outcome !== undefined) return;
    setBusy(true);
    try {
      const result = await client.submitAttempt(view.session.reviewSessionId, entry.itemId, payload, selfAssessment);
      setOutcomes((prev) => ({ ...prev, [entry.itemId]: result }));
      setAnswer(null);
    } finally {
      setBusy(false);
    }
  };

  const advance = () => {
    const remaining = items.slice(currentIndex + 1).some((item) => !item.answered);
    if (!remaining) {
      setPhase({ kind: "done" });
      return;
    }
    // 下一题：清空本地作答（outcomes 保留供回看）
    setAnswer(null);
    setView((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            session: {
              ...prev.session,
              items: prev.session.items.map((item) => (item.itemId === entry.itemId ? { ...item, answered: true, result: outcome?.result ?? null } : item))
            }
          }
    );
  };

  return (
    <section className="review-session">
      <h1>
        {sessionMode === "wrong-answer" ? "错题重练" : "到期复习"} <span className="muted">（闭卷回忆）</span>
      </h1>
      <p className="page-meta">
        第 {currentIndex + 1}/{items.length} 题
      </p>

      <div className="review-question">
        <p>
          <strong>{question.prompt}</strong>
        </p>

        {question.type === "single-choice" && (
          <div>
            {question.choices!.map((choice) => (
              <label key={choice.id}>
                <input
                  type="radio"
                  name={entry.itemId}
                  checked={answer === choice.id}
                  disabled={outcome !== undefined}
                  onChange={() => setAnswer(choice.id)}
                />
                {choice.text}
              </label>
            ))}
          </div>
        )}
        {question.type === "multiple-choice" && (
          <div>
            {question.choices!.map((choice) => (
              <label key={choice.id}>
                <input
                  type="checkbox"
                  checked={((answer as string[]) ?? []).includes(choice.id)}
                  disabled={outcome !== undefined}
                  onChange={(event) =>
                    setAnswer((prev: unknown) => {
                      const current = (prev as string[]) ?? [];
                      return event.target.checked ? [...current, choice.id] : current.filter((id) => id !== choice.id);
                    })
                  }
                />
                {choice.text}
              </label>
            ))}
          </div>
        )}
        {question.type === "short-answer" && (
          <input
            type="text"
            value={(answer as string) ?? ""}
            disabled={outcome !== undefined}
            onChange={(event) => setAnswer(event.target.value)}
            placeholder="凭记忆作答，不要翻看材料"
          />
        )}
        {question.type === "self-check" && outcome === undefined && (
          <div>
            <ul>
              {question.rubric!.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
            <button type="button" className="button" disabled={busy} onClick={() => void submit({ selfAssessment: "pass" }, "pass")}>
              能讲清楚（通过）
            </button>{" "}
            <button type="button" className="button secondary" disabled={busy} onClick={() => void submit({ selfAssessment: "gap-found" }, "gap-found")}>
              有缺口
            </button>
          </div>
        )}
        {question.type === "self-check" && outcome !== undefined && (
          <p role="status" className={outcome.result === "pass" ? "muted" : "error-panel"}>
            {outcome.result === "pass" ? "✓ 已确认掌握" : "✗ 已标记缺口"}
          </p>
        )}
        {question.type === "recall-prompt" && (
          <div>
            <button
              type="button"
              className="button"
              disabled={busy || outcome !== undefined}
              onClick={() => void submit({ recalled: true }, null)}
            >
              我已尽力回忆
            </button>
            {outcome !== undefined && (
              <ul>
                {question.hints!.map((hint, index) => (
                  <li key={index}>{hint}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {(question.type === "single-choice" || question.type === "multiple-choice" || question.type === "short-answer") && (
          <button
            type="button"
            className="button secondary"
            disabled={busy || outcome !== undefined}
            onClick={() => void submit(answer, null)}
          >
            提交答案
          </button>
        )}

        {outcome !== undefined && (
          <div>
            <p role="status" className={outcome.result === "pass" ? "muted" : "error-panel"}>
              {outcome.result === "pass" ? "✓ " : "✗ "}
              {outcome.feedback !== "" ? outcome.feedback : outcome.result === "pass" ? "通过" : "发现缺口"}
              <span className="muted">（下次复习时间 {new Date(outcome.nextReviewAt).toLocaleString("zh-CN")}）</span>
            </p>
            <button type="button" className="button" onClick={advance}>
              {isLast ? "查看汇总" : "下一题"}
            </button>
          </div>
        )}
      </div>

      <p className="muted">已作答 {answeredCount}/{items.length} 题 · 复习不写主线进度</p>
      <p>
        <Link className="button secondary" to={`/review/courses/${courseId}`}>
          中途退出
        </Link>
      </p>
    </section>
  );
}
