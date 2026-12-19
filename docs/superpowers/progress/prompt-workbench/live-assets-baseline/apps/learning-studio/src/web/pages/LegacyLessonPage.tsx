import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { createCatalogClient, type CatalogClient } from "../api/catalog-client.js";
import type { LegacyAssetSummary } from "../../shared/api-contracts.js";

type LegacyState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; asset: LegacyAssetSummary };

/**
 * Read-only viewer for legacy course HTML. The page is rendered exclusively inside
 * an iframe with sandbox="" (no permissions granted) pointing at the sandboxed
 * API route; nothing here writes learning progress.
 */
export function LegacyLessonPage({ client: clientProp }: { client?: CatalogClient }) {
  const [client] = useState<CatalogClient>(() => clientProp ?? createCatalogClient());
  const { courseId, assetId } = useParams<{ courseId: string; assetId: string }>();
  const [state, setState] = useState<LegacyState>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ phase: "loading" });
    if (courseId === undefined) return () => undefined as void;
    client
      .getCourse(courseId)
      .then((result) => {
        if (cancelled) return;
        const asset =
          result.course.legacyAssets.find((entry) => entry.id === assetId) ??
          result.course.versions.flatMap((version) => version.legacyAssets).find((entry) => entry.id === assetId) ??
          null;
        if (asset === null) {
          setState({ phase: "error", message: "未找到该旧版页面（资产 ID 无效）" });
        } else {
          setState({ phase: "ready", asset });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, courseId, assetId]);

  return (
    <section>
      <Link to={courseId !== undefined ? `/learn/courses/${courseId}` : "/learn/courses"} className="back-link">
        ← 返回课程
      </Link>

      {state.phase === "loading" && <p className="muted" role="status">正在打开旧版页面…</p>}

      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>无法打开旧版页面：{state.message}</span>
        </div>
      )}

      {state.phase === "ready" && courseId !== undefined && assetId !== undefined && (
        <>
          <h1>{state.asset.label}</h1>
          <p className="sandbox-note">
            旧课程 HTML · 只读沙箱预览：页面脚本被禁用，不会写入学习进度（待迁移内容）。
          </p>
          <iframe
            className="legacy-frame"
            title={state.asset.label}
            sandbox=""
            src={`/api/courses/${courseId}/legacy/${assetId}`}
          />
        </>
      )}
    </section>
  );
}
