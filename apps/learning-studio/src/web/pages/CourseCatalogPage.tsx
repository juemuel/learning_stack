import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createCatalogClient, type CatalogClient } from "../api/catalog-client.js";
import { statusLabel } from "../status.js";
import type { CourseSummary } from "../../shared/api-contracts.js";

type CatalogState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; courses: CourseSummary[]; scannedAt: string };

export function CourseCatalogPage({ client: clientProp }: { client?: CatalogClient }) {
  // Lazy-init once: a per-render default would change identity every render and
  // retrigger the load effect in an infinite loop.
  const [client] = useState<CatalogClient>(() => clientProp ?? createCatalogClient());
  const [state, setState] = useState<CatalogState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const result = await client.listCourses();
      setState({ phase: "ready", courses: result.courses, scannedAt: result.scannedAt });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section>
      <h1>课程</h1>
      <p className="page-meta">来自 data/ 的只读导入 · 扫描时间 {formatTime(state.phase === "ready" ? state.scannedAt : null)}</p>

      {state.phase === "loading" && <p className="muted" role="status">正在加载课程…</p>}

      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>无法加载课程：{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void load()}>
            重试
          </button>
        </div>
      )}

      {state.phase === "ready" && state.courses.length === 0 && (
        <p className="muted">未发现任何课程。请确认 data/ 目录中存在 docs/course-state.json。</p>
      )}

      {state.phase === "ready" && state.courses.length > 0 && (
        <ul className="course-list">
          {state.courses.map((course) => (
            <li key={course.id}>
              <Link to={`/learn/courses/${course.id}`} className="course-card-link">
                <span className="course-title">{course.title}</span>
                <span className="status-badge" data-status={course.status}>
                  {statusLabel(course.status)}
                </span>
                <span className="course-meta">
                  当前版本 {course.currentVersion ?? "—"} · 共 {course.versions.length} 个版本 · {course.sourcePath}
                </span>
                {course.warningCount > 0 && <span className="warning-chip">{course.warningCount} 条导入提醒</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="footnote">Slice 1 为只读导入阶段：这里不显示学习进度、连续天数或统计信息。</p>
    </section>
  );
}

function formatTime(iso: string | null): string {
  if (iso === null) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("zh-CN", { hour12: false });
}
