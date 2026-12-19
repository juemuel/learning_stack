import {WorkbenchCourseReturn} from "../components/WorkbenchCourseReturn.js";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { createCatalogClient, type CatalogClient } from "../api/catalog-client.js";
import { createLearningClient, type LearningClient, type VersionStatus } from "../api/learning-client.js";
import { ApiError } from "../api/authoring-client.js";
import { statusLabel } from "../status.js";
import { Collapse } from "../ui/Collapse.js";
import type { CourseSummary, ImportWarning } from "../../shared/api-contracts.js";

type DetailState =
  | { phase: "loading" }
  | { phase: "error"; message: string; legacy?: CourseSummary }
  | { phase: "ready"; course: CourseSummary; warnings: ImportWarning[] }
  /** 已激活课程的版本路线，可覆盖同 ID 的旧课程并保留旧 HTML 入口。 */
  | { phase: "ai-ready"; title: string; versions: VersionStatus[]; adaptive: boolean; legacy?: { course: CourseSummary; warnings: ImportWarning[] } };

/** 最小 POST 助手（Idempotency-Key 必带；失败静默由调用方 reload 兜底）。 */
async function requestPost(path: string, key: string): Promise<void> {
  await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key } }).catch(() => undefined);
}

/** AI 版本状态 → 徽章文案（完成/生成/失败/生成中多态；design 2026-09-24 §5）。 */
function aiVersionBadge(version: VersionStatus): { label: string; status: string } {
  if (version.completed) return { label: "已完成", status: "mastered" };
  if (version.hasSnapshot || version.ready) return { label: "已生成 · 可学习", status: "in-progress" };
  if (version.generationStatus === "queued" || version.generationStatus === "running") {
    return { label: "生成中…", status: "generating" };
  }
  if (version.generationStatus === "failed") {
    return { label: "生成失败", status: "failed" };
  }
  if (version.generationStatus === "recovery-required") {
    return { label: "待恢复", status: "recovery" };
  }
  return { label: "未生成", status: "not-started" };
}

export function CourseDetailPage({ client: clientProp }: { client?: CatalogClient }) {
  const [client] = useState<CatalogClient>(() => clientProp ?? createCatalogClient());
  const [learning] = useState<LearningClient>(() => createLearningClient());
  const { courseId } = useParams<{ courseId: string }>();
  const [state, setState] = useState<DetailState>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ phase: "loading" });
    if (courseId !== undefined) {
      void (async () => {
        let legacy: { course: CourseSummary; warnings: ImportWarning[] } | undefined;
        try {
          legacy = await client.getCourse(courseId);
        } catch { /* AI-only courses are absent from the legacy catalog. */ }
        let outline: Awaited<ReturnType<LearningClient["getOutlineView"]>>;
        try {
          outline = await learning.getOutlineView(courseId);
        } catch (error) {
          if (cancelled) return;
          if (legacy !== undefined && error instanceof ApiError && error.status === 404) {
            setState({ phase: "ready", ...legacy });
          } else {
            setState({ phase: "error", message: legacy === undefined ? "课程不存在或不可读" : "版本状态不可读，请稍后重试", ...(legacy === undefined ? {} : { legacy: legacy.course }) });
          }
          return;
        }
        try {
          if (legacy !== undefined && outline.current === null) {
            if (!cancelled) setState({ phase: "ready", ...legacy });
            return;
          }
          const statuses = await learning.versionStatuses(courseId);
          if (!cancelled) setState({ phase: "ai-ready", title: legacy?.course.title ?? (outline.title || courseId), versions: statuses.versions, adaptive: outline.current?.runtimeMode === "adaptive-activity", ...(legacy === undefined ? {} : { legacy }) });
        } catch {
          if (cancelled) return;
          setState({ phase: "error", message: legacy === undefined ? "课程不存在或不可读" : "版本状态不可读，请稍后重试", ...(legacy === undefined ? {} : { legacy: legacy.course }) });
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [client, learning, courseId]);

  const reloadList = async () => {
    if (state.phase !== "ai-ready" || courseId === undefined) return;
    try {
      const statuses = await learning.versionStatuses(courseId);
      setState({ ...state, versions: statuses.versions });
    } catch {
      /* 保留当前展示 */
    }
  };

  /** 用户显式「开始生成」（审批条件 4 自救入口；服务端幂等去重，再点不建第二个 Job）。 */
  const startVersion = async (version: { blueprintId: string }) => {
    await requestPost(`/api/courses/${courseId}/versions/${version.blueprintId}/generation`, crypto.randomUUID());
    await reloadList();
  };


  /** 失败 Job 重试：走原 Job retry 端点（不新建业务身份）。 */
  const retryVersion = async (version: { blueprintId: string; generationJobId?: string }) => {
    if (version.generationJobId === undefined) return;
    await requestPost(
      `/api/courses/${courseId}/generation-jobs/${version.generationJobId}/retry`,
      crypto.randomUUID()
    );
    await reloadList();
  };

  return (
    <section>
      <WorkbenchCourseReturn courseId={courseId??""}/><Link to="/learn/courses" className="back-link">
        ← 返回课程列表
      </Link>

      {state.phase === "loading" && <p className="muted" role="status">正在加载课程详情…</p>}

      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>无法加载课程详情：{state.message}</span>
        </div>
      )}

      {state.phase === "error" && state.legacy !== undefined && (
        <section aria-labelledby="legacy-materials-heading">
          <h2 id="legacy-materials-heading">原 HTML 只读资料</h2>
          <p className="muted">系统版本状态暂不可读，仍可查看原课程资料。</p>
          <ul>
            {[...state.legacy.legacyAssets, ...state.legacy.versions.flatMap((version) => version.legacyAssets)].map((asset) => (
              <li key={asset.id}>
                <Link to={`/learn/courses/${state.legacy!.id}/legacy/${asset.id}`} className="legacy-link">
                  {asset.kind === "lesson" ? "打开旧版学习页：" : asset.kind === "summary" ? "打开旧版总结页：" : "打开旧版进度页："}{asset.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {state.phase === "ai-ready" && (
        <>
          <h1>{state.title}</h1>
          <p className="detail-status-line">
            <span className="detail-meta-inline">
              共 {state.versions.length} 个版本 · 已完成 {state.versions.filter((v) => v.completed).length} 个 · 已生成{" "}
              {state.versions.filter((v) => v.hasSnapshot || v.ready).length} 个
            </span>
          </p>

          <section aria-labelledby="learnable-heading">
            <h2 id="learnable-heading">版本路线</h2>
            <p className="muted">{state.adaptive ? "版本按顺序解锁；逐 Activity 学习在进入版本后生成当前活动，完成检查点后携带作答信息生成下一步。" : "版本按顺序解锁；内容在解锁前由系统预生成，生成状态见各版本徽标。"}</p>
            <ol className="version-list">
              {state.versions.map((version, index) => {
                const badge = aiVersionBadge(version);
                // 主线顺序解锁：存在更早未完成版本 → 锁定（不可点，提示先修前置）
                const earlierIncomplete = state.versions.slice(0, index).find((v) => !v.completed);
                const locked = earlierIncomplete !== undefined && !version.completed;
                // 解锁参照 = 紧邻前序版本（逐级链式解锁）：v3 显示「完成 v2 后解锁」，
                // 而不是「第一个未完成的 v1」——后者会误导为完成 v1 即全部解锁（2026-09-24 用户报障）
                const predecessor = index > 0 ? state.versions[index - 1]! : null;
                return (
                  <li key={version.blueprintId} className="version-row">
                    <span className="version-id">{version.blueprintId}</span>
                    {locked ? (
                      <span className="version-title course-card-static" aria-disabled="true">
                        {version.title}
                      </span>
                    ) : (
                      <Link to={`/learn/courses/${courseId}/versions/${version.blueprintId}${version.completed ? "/details" : ""}`} className="version-title">
                        {version.title}
                      </Link>
                    )}
                    <span className="status-badge" data-status={badge.status}>
                      {locked ? `完成 ${predecessor?.blueprintId ?? earlierIncomplete!.blueprintId} 后解锁` : badge.label}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}

      {(state.phase === "ready" || (state.phase === "ai-ready" && state.legacy !== undefined)) && (() => {
        const legacy = state.phase === "ready" ? state : state.legacy!;
        return <>
          {state.phase === "ready" && <>
          <h1>{legacy.course.title}</h1>
          <p className="detail-status-line">
            <span className="status-badge" data-status={legacy.course.status}>
              {statusLabel(legacy.course.status)}
            </span>
            <span className="detail-meta-inline">
              当前版本 {legacy.course.currentVersion ?? "—"} · 共 {legacy.course.versions.length} 个版本
            </span>
          </p>

          {legacy.warnings.length > 0 && (
            <p className="import-notice">
              <span>导入时发现 {legacy.warnings.length} 项待处理问题</span>
              <Link to="/author/courses">在制作工作区查看</Link>
            </p>
          )}

          </>}
          <section aria-labelledby="legacy-heading">
            <h2 id="legacy-heading">{state.phase === "ai-ready" ? "原 HTML 学习与总结" : "可学习内容"}</h2>
            {legacy.course.versions.every((version) => version.legacyAssets.length === 0) &&
              legacy.course.legacyAssets.length === 0 && (
                <p className="muted">本课程尚未生成可学习页面。</p>
              )}
            {legacy.course.legacyAssets.filter((asset) => asset.kind === "progress").length > 0 && (
              <p className="progress-links">
                {legacy.course.legacyAssets
                  .filter((asset) => asset.kind === "progress")
                  .map((asset) => (
                    <Link
                      key={asset.id}
                      to={`/learn/courses/${legacy.course.id}/legacy/${asset.id}`}
                      className="legacy-link"
                    >
                      打开旧版进度页：{asset.label}
                    </Link>
                  ))}
              </p>
            )}
            <ol className="version-list">
              {legacy.course.versions
                .filter((version) => version.legacyAssets.length > 0)
                .map((version) => (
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
                          to={`/learn/courses/${legacy.course.id}/legacy/${asset.id}`}
                          className="legacy-link"
                        >
                          {asset.kind === "lesson" ? "打开旧版学习页：" : "打开旧版总结页："}
                          {asset.label}
                        </Link>
                      ))}
                    </span>
                  </li>
                ))}
            </ol>
          </section>

          {legacy.course.versions.some((version) => version.legacyAssets.length === 0) && (
            <Collapse
              className="pending-versions"
              summary={`另有 ${
                legacy.course.versions.filter((version) => version.legacyAssets.length === 0).length
              } 个版本尚未生成课程页面`}
            >
              <ul className="pending-version-list">
                {legacy.course.versions
                  .filter((version) => version.legacyAssets.length === 0)
                  .map((version) => (
                    <li key={version.id}>
                      <span className="version-id">{version.id}</span>
                      <span className="version-title">{version.title}</span>
                      <span className="status-badge" data-status={version.status}>
                        {statusLabel(version.status)}
                      </span>
                    </li>
                  ))}
              </ul>
            </Collapse>
          )}

          <p className="footnote">旧版 HTML 以只读沙箱 iframe 打开；Slice 1 不记录学习进度或答题数据。</p>
        </>;
      })()}
    </section>
  );
}
