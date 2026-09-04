import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";

type ViewState = { phase: "form" } | { phase: "generating" } | { phase: "error"; message: string };

function friendlyError(error: unknown): string {
  if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
    return "这个请求之前已经提交过，请调整描述后重试";
  }
  if (error instanceof ApiError && error.code === "AI_UNAVAILABLE") {
    // 用户侧文案不带配置细节；配置详情留在服务端日志/内部诊断
    return "AI 服务暂时不可用，请稍后重试";
  }
  return error instanceof Error ? error.message : "生成失败";
}

/**
 * NL 大纲入口（spec §3.1 第 1 步 / §16）：一句话描述 → 生成 → 跳转到课程大纲页审阅（S-12）。
 * 幂等 key 绑定「最近一次提交的描述」：描述未变时重试复用同 key（重放语义），描述变了
 * 自动换新 key；IDEMPOTENCY_KEY_REUSED 时清空绑定强制下次换新。
 */
export function NlSyllabusCreatePage({ client: clientProp }: { client?: SyllabusClient }) {
  const [client] = useState<SyllabusClient>(() => clientProp ?? createSyllabusClient());
  const navigate = useNavigate();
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
      navigate(`/author/syllabus/${result.courseId}`);
    } catch (error) {
      if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
        setAttempt(null); // 服务器已记录该 key → 下次必须换新
      }
      setView({ phase: "error", message: friendlyError(error) });
    }
  };

  const busy = view.phase === "generating";

  return (
    <section className="nl-syllabus-create">
      <h1>用 AI 创建大纲</h1>
      <p className="page-meta">描述你想学的主题，AI 生成课程大纲与学习路线，随后进入审阅与激活。</p>

      {view.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>{view.message}</span>
          <button type="button" className="button secondary" disabled={busy} onClick={() => void run()}>
            重试
          </button>
        </div>
      )}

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
          <button type="submit" className="button" disabled={busy || brief.trim() === ""}>
            {busy ? "生成中…" : "生成大纲"}
          </button>
        </p>
      </form>
    </section>
  );
}
