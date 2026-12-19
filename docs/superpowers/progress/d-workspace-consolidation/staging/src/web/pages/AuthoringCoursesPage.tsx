import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createAuthoringClient, type AuthoringClient } from "../api/authoring-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";
import type { AuthoringCourseSummary } from "../../shared/api-contracts.js";
import type { AiCourseSummaryRow } from "../../shared/syllabus-contracts.js";

type LibraryState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "done"; courses: AuthoringCourseSummary[] };

type AiState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "done"; rows: AiCourseSummaryRow[] };

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN");
}

function aiStatusText(row: AiCourseSummaryRow): string {
  if (row.state === "activated") {
    return `已激活 · ${row.updatedAt ? `激活于 ${formatTime(row.updatedAt)}` : "激活记录缺失"}`;
  }
  if (row.state === "contract-approved") return "课程设计已确认 · 待生成大纲";
  if (row.state === "contract-draft") return `课程设计草稿 · draftRevision ${row.draftRevision ?? 0}`;
  return `草稿 · draftRevision ${row.draftRevision ?? 0}`;
}

function statusText(course: AuthoringCourseSummary): string {
  if (course.kind === "legacy" && course.legacy) {
    return course.legacy.importWarningCount > 0
      ? `旧课程 · ${course.legacy.importWarningCount} 条导入提醒`
      : "旧课程 · 无导入提醒";
  }
  if (course.draft && course.published) {
    return course.hasUnpublishedChanges
      ? `已发布 ${course.published.revisionId} · 存在未发布草稿 draftRevision ${course.draft.draftRevision}`
      : `已发布 ${course.published.revisionId} · 草稿已同步（draftRevision ${course.draft.draftRevision}）`;
  }
  if (course.draft) return `未发布 · 草稿 draftRevision ${course.draft.draftRevision}`;
  return "";
}

/**
 * 制作库 = 大纲管理壳（spec §12#12，S-13）：AI 课程区 + 其他课程（旧/既有制作课程）
 * 只读行，两区独立加载互不阻塞。行卡片复用既有 .course-list/.course-card-link 体系；
 * 旧制作操作（新建向导/编辑地图/发布记录）不在此页出现——旧路由仅直接 URL 可达（§12#7-8）。
 */
export function AuthoringCoursesPage({ client: clientProp, syllabusClient: syllabusProp }: { client?: AuthoringClient; syllabusClient?: SyllabusClient }) {
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const [syllabus] = useState<SyllabusClient>(() => syllabusProp ?? createSyllabusClient());
  const [state, setState] = useState<LibraryState>({ phase: "loading" });
  const [aiState, setAiState] = useState<AiState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const courses = await client.listCourses();
      setState({ phase: "done", courses });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client]);

  const loadAi = useCallback(async () => {
    setAiState({ phase: "loading" });
    try {
      const rows = await syllabus.listAiCourses();
      setAiState({ phase: "done", rows });
    } catch (error) {
      setAiState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [syllabus]);

  useEffect(() => {
    void load();
    void loadAi();
  }, [load, loadAi]);

  return (
    <section>
      <h1>课程库</h1>
      <p className="page-meta">用一句自然语言让 AI 创建课程（先推导课程设计，确认后生成大纲）；旧课程只读保留。</p>
      <p>
        <Link className="button" to="/author/syllabus/new">用 AI 创建课程</Link>{" "}
        <Link className="button secondary" to="/author/prompts">AI 提示词工作台</Link>
      </p>

      <h2>AI 课程</h2>
      {aiState.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>AI 课程加载失败：{aiState.message}</span>
          <button type="button" className="button secondary" onClick={() => void loadAi()}>重试</button>
        </div>
      )}
      {aiState.phase === "loading" && <p className="muted" role="status">正在加载 AI 课程…</p>}
      {aiState.phase === "done" && aiState.rows.length === 0 && (
        <p className="muted">还没有 AI 课程。用一句话描述想学的内容，AI 帮你生成大纲并规划学习路线。</p>
      )}
      {aiState.phase === "done" && aiState.rows.length > 0 && (
        <ul className="course-list">
          {aiState.rows.map((row) => (
            <li key={row.courseId} className="course-card-link">
              <span className="course-title">{row.title}</span>
              <span className="course-meta">{row.courseId}</span>
              <span className="course-meta">{aiStatusText(row)}</span>
              <p className="library-row-actions">
                <Link
                  to={
                    row.state === "contract-draft" || row.state === "contract-approved"
                      ? `/author/contract/${row.courseId}`
                      : `/author/syllabus/${row.courseId}`
                  }
                >
                  {row.state === "contract-draft" || row.state === "contract-approved" ? "继续课程设计" : "打开大纲"}
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}

      <h2>其他课程（旧课程与既有制作课程）</h2>
      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>加载失败：{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void load()}>重试</button>
        </div>
      )}
      {state.phase === "loading" && <p className="muted" role="status">正在加载课程库…</p>}
      {state.phase === "done" && (
        <ul className="course-list">
          {state.courses.map((course) => (
            <li key={course.id} className="course-card-link">
              <span className="course-title">{course.title}</span>
              <span className="course-meta">{course.id}</span>
              <span className="course-meta">{statusText(course)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
