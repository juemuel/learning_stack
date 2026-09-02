import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createAuthoringClient, type AuthoringClient } from "../api/authoring-client.js";
import type { AuthoringCourseSummary } from "../../shared/api-contracts.js";

type LibraryState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "done"; courses: AuthoringCourseSummary[] };

export function AuthoringCoursesPage({ client: clientProp }: { client?: AuthoringClient }) {
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const [state, setState] = useState<LibraryState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const courses = await client.listCourses();
      setState({ phase: "done", courses });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const statusText = (course: AuthoringCourseSummary): string => {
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
  };

  return (
    <section>
      <h1>课程库</h1>
      <p className="page-meta">创建新课程、编辑草稿并发布；旧课程保持只读。</p>
      <p>
        <Link className="button" to="/author/courses/new">新建课程</Link>
      </p>

      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>加载失败：{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void load()}>重试</button>
        </div>
      )}

      {state.phase === "done" && (
        <ul className="author-course-list">
          {state.courses.map((course) => (
            <li key={course.id} className="author-course-row">
              <div className="author-course-main">
                <span className="course-title">{course.title}</span>
                <span className="course-id">{course.id}</span>
              </div>
              <p className="author-course-status">{statusText(course)}</p>
              {course.kind === "authored" && (
                <p className="author-course-actions">
                  <Link to={`/author/courses/${course.id}/map`}>编辑地图</Link>
                  {course.published && <Link to={`/author/revisions?course=${course.id}`}>发布记录</Link>}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {state.phase === "loading" && <p role="status">正在加载课程库…</p>}
    </section>
  );
}
