import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { createCatalogClient, type CatalogClient } from "../api/catalog-client.js";
import { statusLabel } from "../status.js";
import type { CourseSummary, ImportWarning } from "../../shared/api-contracts.js";

type DetailState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; course: CourseSummary; warnings: ImportWarning[] };

export function CourseDetailPage({ client: clientProp }: { client?: CatalogClient }) {
  const [client] = useState<CatalogClient>(() => clientProp ?? createCatalogClient());
  const { courseId } = useParams<{ courseId: string }>();
  const [state, setState] = useState<DetailState>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ phase: "loading" });
    if (courseId !== undefined) {
      client
        .getCourse(courseId)
        .then((result) => {
          if (!cancelled) setState({ phase: "ready", ...result });
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [client, courseId]);

  return (
    <section>
      <Link to="/learn/courses" className="back-link">
        ← 返回课程列表
      </Link>

      {state.phase === "loading" && <p className="muted" role="status">正在加载课程详情…</p>}

      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>无法加载课程详情：{state.message}</span>
        </div>
      )}

      {state.phase === "ready" && (
        <>
          <h1>{state.course.title}</h1>
          <p className="detail-status-line">
            <span className="status-badge" data-status={state.course.status}>
              {statusLabel(state.course.status)}
            </span>
          </p>
          <dl className="meta-list">
            <div>
              <dt>来源路径</dt>
              <dd>
                <code>{state.course.sourcePath}</code>
              </dd>
            </div>
            <div>
              <dt>当前版本</dt>
              <dd>{state.course.currentVersion ?? "—"}</dd>
            </div>
            <div>
              <dt>版本数</dt>
              <dd>{state.course.versions.length}</dd>
            </div>
          </dl>

          {state.warnings.length > 0 && (
            <section className="warning-panel" aria-labelledby="import-warnings-heading">
              <h2 id="import-warnings-heading">{state.warnings.length} 条导入提醒</h2>
              <ul>
                {state.warnings.map((warning) => (
                  <li key={`${warning.code}-${warning.path}`}>
                    <span className="warning-code">{warning.code}</span> {warning.message}{" "}
                    <code>{warning.path}</code>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {state.course.legacyAssets.filter((asset) => asset.kind === "progress").length > 0 && (
            <section aria-labelledby="course-progress-heading">
              <h2 id="course-progress-heading">课程进度页</h2>
              <ul className="asset-list">
                {state.course.legacyAssets
                  .filter((asset) => asset.kind === "progress")
                  .map((asset) => (
                    <li key={asset.id}>
                      <Link
                        to={`/learn/courses/${state.course.id}/legacy/${asset.id}`}
                        className="legacy-link"
                      >
                        打开旧版进度页：{asset.label}
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="versions-heading">
            <h2 id="versions-heading">版本</h2>
            {state.course.versions.length === 0 && <p className="muted">没有可显示的版本（导入报告见上方）。</p>}
            <ol className="version-list">
              {state.course.versions.map((version) => (
                <li key={version.id} className="version-row">
                  <span className="version-id">{version.id}</span>
                  <span className="version-title">{version.title}</span>
                  <span className="status-badge" data-status={version.status}>
                    {statusLabel(version.status)}
                  </span>
                  <span className="version-assets">
                    {version.legacyAssets.map((asset) => (
                      <Link
                        key={asset.id}
                        to={`/learn/courses/${state.course.id}/legacy/${asset.id}`}
                        className="legacy-link"
                      >
                        {asset.kind === "lesson" ? "打开旧版学习页：" : "打开旧版总结页："}
                        {asset.label}
                      </Link>
                    ))}
                    {version.legacyAssets.length === 0 && (
                      <span className="muted">暂无已生成的旧版 HTML</span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <p className="footnote">旧版 HTML 以只读沙箱 iframe 打开；Slice 1 不记录学习进度或答题数据。</p>
        </>
      )}
    </section>
  );
}
