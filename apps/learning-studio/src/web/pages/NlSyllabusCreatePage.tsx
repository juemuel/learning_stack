import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";

type ViewState =
  | { phase: "form" }
  | { phase: "generating" }
  | { phase: "error"; message: string }
  | { phase: "done"; courseId: string; title: string };

function friendlyError(error: unknown): string {
  if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
    return "这个请求之前已经提交过，请调整描述后重试";
  }
  if (error instanceof ApiError && error.code === "AI_UNAVAILABLE") {
    // 用户侧文案不带配置细节（AI_GATEWAY_* 等）；配置详情留在服务端日志/内部诊断
    return "AI 服务暂时不可用，请稍后重试";
  }
  return error instanceof Error ? error.message : "生成失败";
}

/**
 * NL 大纲入口（spec §3.1 第 1 步）：一句话描述 → 生成大纲。幂等 key 绑定
 * 「最近一次提交的描述」：描述未变时重试复用同 key（重放语义），描述变了则
 * 自动换新 key；IDEMPOTENCY_KEY_REUSED / AI_UNAVAILABLE 之外的失败不清空绑定。
 */
export function NlSyllabusCreatePage({ client: clientProp }: { client?: SyllabusClient }) {
  const [client] = useState<SyllabusClient>(() => clientProp ?? createSyllabusClient());
  const [brief, setBrief] = useState("");
  const [view, setView] = useState<ViewState>({ phase: "form" });
  const [attempt, setAttempt] = useState<{ key: string; brief: string } | null>(null);

  const run = async () => {
    const trimmed = brief.trim();
    if (trimmed === "") return;
    const reuse = attempt !== null && attempt.brief === trimmed;
    const key = reuse ? attempt.key : crypto.randomUUID();
    if (!reuse) setAttempt({ key, brief: trimmed });
    setView({ phase: "generating" });
    try {
      const result = await client.generate(trimmed, key);
      setView({ phase: "done", courseId: result.courseId, title: result.draft.title });
    } catch (error) {
      if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
        setAttempt(null); // 服务器已记录该 key → 下次必须换新
      }
      setView({ phase: "error", message: friendlyError(error) });
    }
  };

  const reset = () => {
    setBrief("");
    setAttempt(null);
    setView({ phase: "form" });
  };

  const busy = view.phase === "generating";
  const canSubmit = brief.trim() !== "" && !busy;

  return (
    <section className="nl-syllabus-create">
      <h1>用 AI 创建大纲</h1>
      <p className="page-meta">描述你想学的主题，AI 先生成课程大纲与学习路线；审阅、微调与激活在下一步提供。</p>

      {view.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>{view.message}</span>
          <button type="button" className="button secondary" disabled={busy} onClick={() => void run()}>
            重试
          </button>
        </div>
      )}

      {view.phase === "done" ? (
        <section aria-live="polite">
          <h2>生成完成</h2>
          <dl className="summary-list">
            <dt>课程名称</dt>
            <dd>{view.title}</dd>
            <dt>课程 ID</dt>
            <dd>{view.courseId}</dd>
          </dl>
          <p className="muted">大纲草稿已保存（draftRevision 0）。审阅、微调与激活将在「课程大纲页」接入后提供。</p>
          <p>
            <Link className="button" to="/author/courses">返回课程库</Link>
            <button type="button" className="button secondary" onClick={reset}>再创建一门</button>
          </p>
        </section>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <label>
            你的学习目标
            <textarea
              value={brief}
              onChange={(event) => setBrief(event.target.value)}
              rows={5}
              placeholder="例如：我想从零开始学日语五十音，并学会做自我介绍。"
              aria-describedby="brief-hint"
            />
          </label>
          <p id="brief-hint" className="muted">描述越具体，生成的大纲越贴合你的目标。</p>
          <p>
            <button type="submit" className="button" disabled={!canSubmit}>
              {busy ? "生成中…" : "生成大纲"}
            </button>
          </p>
        </form>
      )}
    </section>
  );
}
