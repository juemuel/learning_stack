import { useCallback, useState } from "react";
import { createCatalogClient, type CatalogClient } from "../api/catalog-client.js";
import type { CourseSummary, ImportWarning } from "../../shared/api-contracts.js";

type ScanState =
  | { phase: "idle" }
  | { phase: "scanning" }
  | { phase: "error"; message: string }
  | { phase: "done"; courses: CourseSummary[]; warnings: ImportWarning[] };

/**
 * Authoring workspace course library for Slice 1: a read-only dry-run import scan
 * that produces an import report. It never writes to data/ and exposes no
 * learning-progress controls.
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
            共发现 {state.courses.length} 门课程 · {state.warnings.length} 条提醒（只读预演，未写入任何文件）
          </p>
          {state.warnings.length > 0 && (
            <section className="warning-panel" aria-labelledby="scan-warnings-heading">
              <h2 id="scan-warnings-heading">导入提醒</h2>
              <ul>
                {state.warnings.map((warning) => (
                  <li key={`${warning.courseId}-${warning.code}-${warning.path}`}>
                    <span className="warning-code">{warning.code}</span> {warning.message}{" "}
                    <code>{warning.path}</code>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <ul className="course-list">
            {state.courses.map((course) => (
              <li key={course.id} className="course-line">
                <span className="course-title">{course.title}</span>
                <span className="course-meta">
                  {course.sourcePath} · {course.versions.length} 个版本
                  {course.warningCount > 0 ? ` · ${course.warningCount} 条导入提醒` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="footnote">草稿、审核、发布与 AI 任务在后续切片提供；当前导入仅为只读预演。</p>
    </section>
  );
}
