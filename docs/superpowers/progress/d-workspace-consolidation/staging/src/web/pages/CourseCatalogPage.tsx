import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createCatalogClient, type CatalogClient } from "../api/catalog-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";
import { createLearningClient, type LearningClient, type VersionStatus } from "../api/learning-client.js";
import type { AiCourseSummaryRow } from "../../shared/syllabus-contracts.js";
import { statusLabel } from "../status.js";
import type { CourseSummary } from "../../shared/api-contracts.js";

/** 已激活课程的学习入口：第一个未完成版本；全部完成或状态不可读 → null（无可学内容）。 */
function learnEntryHref(courseId: string, statuses: VersionStatus[] | null | undefined): string | null {
  if (statuses === undefined || statuses === null) return null;
  const next = statuses.find((entry) => !entry.completed);
  return next === undefined ? null : `/learn/courses/${courseId}/versions/${next.blueprintId}`;
}


function activatedMeta(courseId: string, statuses: VersionStatus[] | null | undefined): string {
  if (statuses === undefined) return "正在读取版本状态… · 查看版本总览";
  if (statuses === null) return "版本状态暂不可读 · 查看版本总览";
  const entry = learnEntryHref(courseId, statuses);
  return entry === null ? "主线已全部完成 · 查看版本总览" : `下一步：${entry.split("/").pop()} · 查看版本总览`;
}

type CatalogState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; courses: CourseSummary[]; scannedAt: string };

export function CourseCatalogPage({
  client: clientProp,
  syllabusClient: syllabusProp
}: {
  client?: CatalogClient;
  syllabusClient?: SyllabusClient;
}) {
  // Lazy-init once: a per-render default would change identity every render and
  // retrigger the load effect in an infinite loop.
  const [client] = useState<CatalogClient>(() => clientProp ?? createCatalogClient());
  const [syllabus] = useState<SyllabusClient>(() => syllabusProp ?? createSyllabusClient());
  const [learning] = useState<LearningClient>(() => createLearningClient());
  const [aiCourses, setAiCourses] = useState<AiCourseSummaryRow[] | null>(null);
  const [entryStatuses, setEntryStatuses] = useState<Record<string, VersionStatus[] | null>>({});
  const [state, setState] = useState<CatalogState>({ phase: "loading" });

  // S-B（裁定 3）：学习端目录列出 AI 课程（kind:"new"）。入口分流：草稿 → 制作端大纲页；
  // 已激活 → 版本学习页（第一个未完成版本，状态源与大纲页一致）；无可学入口 → 行不可点击。
  useEffect(() => {
    let stale = false;
    syllabus
      .listAiCourses()
      .then(async (rows) => {
        if (stale) return;
        setAiCourses(rows);
        const activated = rows.filter((row) => row.state === "activated");
        const loaded = await Promise.all(
          activated.map(async (row) => {
            try {
              return [row.courseId, (await learning.versionStatuses(row.courseId)).versions] as const;
            } catch {
              return [row.courseId, null] as const;
            }
          })
        );
        if (!stale) setEntryStatuses(Object.fromEntries(loaded));
      })
      .catch(() => {
        if (!stale) setAiCourses([]);
      });
    return () => {
      stale = true;
    };
  }, [syllabus, learning]);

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

  const aiOnlyRows = (aiCourses ?? []).filter((row) => state.phase !== "ready" || !state.courses.some((course) => course.id === row.courseId));

  return (
    <section>
      <h1>课程</h1>
      {aiOnlyRows.length > 0 && (
        <div>
          <h2>AI 课程</h2>
          <ul className="course-list">
            {aiOnlyRows.map((row) => {
              // 总览优先：课程卡进入版本总览页（/learn/courses/:id），
              // 由用户从清单选择版本；草稿仍直达大纲审阅页。
              const href = row.state === "draft" ? `/author/syllabus/${row.courseId}` : `/learn/courses/${row.courseId}`;
              const meta = row.state === "draft" ? "大纲草稿中 · 前往审阅" : activatedMeta(row.courseId, entryStatuses[row.courseId]);
              const card = (
                <>
                  <span className="course-title">{row.title}</span>
                  <span className="course-meta">{meta}</span>
                </>
              );
              return (
                <li key={row.courseId}>
                  <Link to={href} className="course-card-link">
                    {card}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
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
                  {aiCourses?.some((row) => row.courseId === course.id && row.state === "activated")
                    ? activatedMeta(course.id, entryStatuses[course.id])
                    : `当前版本 ${course.currentVersion ?? "—"} · 共 ${course.versions.length} 个版本`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="footnote">选择课程查看版本总览；旧 HTML 资料与系统生成的学习内容均可从课程内进入。</p>
    </section>
  );
}

function formatTime(iso: string | null): string {
  if (iso === null) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString("zh-CN", { hour12: false });
}
