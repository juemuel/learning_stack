import { useCallback, useState } from "react";
import { createCatalogClient, type CatalogClient } from "../api/catalog-client.js";
import { warningLabel } from "../status.js";
import { Collapse } from "../ui/Collapse.js";
import type { CourseSummary, ImportWarning } from "../../shared/api-contracts.js";

type ScanState =
  | { phase: "idle" }
  | { phase: "scanning" }
  | { phase: "error"; message: string }
  | { phase: "done"; courses: CourseSummary[]; warnings: ImportWarning[] };

function aggregateByCode(warnings: ImportWarning[]): Array<{ code: ImportWarning["code"]; count: number }> {
  const counts = new Map<ImportWarning["code"], number>();
  for (const warning of warnings) {
    counts.set(warning.code, (counts.get(warning.code) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/**
 * Authoring workspace course library for Slice 1: a read-only dry-run import scan
 * that produces a grouped import report (summary -> per-course groups -> per-code
 * aggregates -> expandable technical details). Raw warnings are only rendered
 * inside an explicitly expanded 技术详情 so the default page stays compact.
 */
export function AuthoringCoursesPage({ client: clientProp }: { client?: CatalogClient }) {
  const [client] = useState<CatalogClient>(() => clientProp ?? createCatalogClient());
  const [state, setState] = useState<ScanState>({ phase: "idle" });

  const scan = useCallback(async () => {
    setState({ phase: "scanning" });
    try {
      const result = await client.scanImports();
      setState({ phase: "done", courses: result.courses, warnings: result.warnings });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client]);

  return (
    <section>
      <h1>课程库</h1>
      <p className="page-meta">
        对 data/ 中的现有课程执行只读导入预演（dry-run）：生成导入报告，不修改任何课程文件。
      </p>

      <p>
        <button type="button" className="button" onClick={() => void scan()} disabled={state.phase === "scanning"}>
          {state.phase === "scanning" ? "正在扫描…" : "执行导入扫描（只读预演）"}
        </button>
      </p>

      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>导入扫描失败：{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void scan()}>
            重试
          </button>
        </div>
      )}

      {state.phase === "done" && (
        <>
          <p className="scan-summary" role="status">
            共发现 {state.courses.length} 门课程 · {state.warnings.length} 条提醒 ·{" "}
            {state.warnings.filter((warning) => warning.code === "INVALID_STATE_FILE").length} 个错误
            （只读预演，未写入任何文件）
          </p>

          <ul className="report-course-list">
            {state.courses.map((course) => {
              const courseWarnings = state.warnings.filter((warning) => warning.courseId === course.id);
              return (
                <li key={course.id}>
                  <Collapse
                    className="report-course"
                    summary={
                      <>
                        <span className="course-title">{course.title}</span>
                        <span className={courseWarnings.length > 0 ? "report-count" : "report-count ok"}>
                          {courseWarnings.length > 0 ? `${courseWarnings.length} 条提醒` : "无导入提醒"}
                        </span>
                      </>
                    }
                  >
                    {courseWarnings.length === 0 ? (
                      <p className="muted">该课程导入时未发现问题。</p>
                    ) : (
                      <>
                        <ul className="report-aggregates">
                          {aggregateByCode(courseWarnings).map(({ code, count }) => (
                            <li key={code}>
                              {warningLabel(code)} × {count}
                            </li>
                          ))}
                        </ul>
                        <Collapse summary="技术详情" className="tech-details">
                          <ul>
                            {courseWarnings.map((warning) => (
                              <li key={`${warning.code}-${warning.path}`}>
                                <span className="warning-code">{warning.code}</span> {warning.message}{" "}
                                <code>{warning.path}</code>
                              </li>
                            ))}
                          </ul>
                        </Collapse>
                      </>
                    )}
                  </Collapse>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <p className="footnote">草稿、审核、发布与 AI 任务在后续切片提供；当前导入仅为只读预演。</p>
    </section>
  );
}
