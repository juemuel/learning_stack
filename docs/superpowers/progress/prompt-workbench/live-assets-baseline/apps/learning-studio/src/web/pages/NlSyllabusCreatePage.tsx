import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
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
  if (error instanceof ApiError && error.code === "CONTRACT_GATE_FAILED") {
    return "AI 生成的课程设计未通过质量检查，请重试或把意图描述得更具体";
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
      // Task 6（spec 2026-09-21 §5）：一句 seed → Contract 审阅页（无前置问卷）
      const result = await client.generateContract(trimmed, key);
      navigate(`/author/contract/${result.courseId}`);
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
      <p><Link className="button secondary" to="/author/courses">返回课程库</Link></p>
      <h1>用 AI 创建课程</h1>
      <p className="page-meta">写下你想学的主题或一句意图，AI 先推导课程设计（主线、边界、掌握规则），你确认后再生成大纲。</p>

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
            placeholder="例如：创建一门 CFA Level II 渐进式学习课程。"
            aria-describedby="brief-hint"
          />
        </label>
        <p id="brief-hint" className="muted">课程重点、学习顺序、练习与复习规则都由 AI 推导，你只需要在结果页确认或用一句话修改。</p>
        <p>
          <button type="submit" className="button" disabled={busy || brief.trim() === ""}>
            {busy ? "创建中…" : "创建课程设计"}
          </button>
        </p>
      </form>
    </section>
  );
}
