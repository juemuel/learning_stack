import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { CompletedVersionDetails } from "../../shared/api-contracts.js";
import { createLearningClient, type LearningClient } from "../api/learning-client.js";
import { TeachingSections } from "./VersionLearningPage.js";
import { LearningEvidencePanel } from "../components/LearningEvidencePanel.js";

/** Completed versions only read saved material; no learning session or generation is started. */
export function CompletedVersionDetailsPage({ client: suppliedClient }: { client?: LearningClient }) {
  const { courseId = "", blueprintId = "" } = useParams();
  const [client] = useState(() => suppliedClient ?? createLearningClient());
  const [state, setState] = useState<{ details?: CompletedVersionDetails; error?: string }>({});
  useEffect(() => {
    let cancelled = false;
    setState({});
    client.getCompletedVersionDetails(courseId, blueprintId).then(details => {
      if (!cancelled) setState({ details });
    }).catch((error: unknown) => {
      if (!cancelled) setState({ error: error instanceof Error ? error.message : "无法读取版本详情" });
    });
    return () => { cancelled = true; };
  }, [client, courseId, blueprintId]);
  const details = state.details;
  const lesson = details?.legacyAssets.find(asset => asset.kind === "lesson");
  const summaryAssets = details?.legacyAssets.filter(asset => asset.kind === "summary") ?? [];
  return <section>
    <Link className="back-link" to={`/learn/courses/${courseId}`}>← 返回课程</Link>
    {state.error && <p className="error-panel" role="alert">无法查看版本详情：{state.error}</p>}
    {!details && !state.error && <p role="status">正在读取版本详情…</p>}
    {details && <>
      <h1>{details.blueprint.id} · {details.blueprint.title}</h1>
      <p className="sandbox-note">已完成 · 只读查看，不会写入学习进度或重新生成内容。</p>
      <p>学习目标：{details.blueprint.learningGoal}</p>
      <p className="muted">预计学习时间：{details.blueprint.estimatedStudyTime} · 完成时间：{details.completedAt ? new Date(details.completedAt).toLocaleString("zh-CN") : "未记录"}</p>
      <LearningEvidencePanel evidence={details.learningEvidence}/>
      <nav className="completed-next-actions" aria-label="学习后的下一步">
        <Link className="button secondary" to={`/learn/courses/${encodeURIComponent(courseId)}`}>查看课程进度</Link>
        <Link className="button secondary" to={`/review/courses/${encodeURIComponent(courseId)}`}>前往复习</Link>
        <Link to="/learn/mistakes">回看误区档案 →</Link>
      </nav>
      {details.activities.map(activity => <section className="teaching-panel" id={`completed-activity-${activity.id}`} key={activity.id}>
        <h2>{activity.title}</h2><p className="muted">{activity.purpose}</p>
        <TeachingSections blocks={activity.contentBlocks} />
      </section>)}
      {details.summary && <section><h2>学习小结</h2><p style={{ whiteSpace: "pre-wrap" }}>{details.summary}</p></section>}
      {lesson && <section><h2>原学习页</h2><p className="sandbox-note">旧教材只读预览，页面脚本已禁用。</p><iframe className="legacy-frame" title={lesson.label} sandbox="" src={`/api/courses/${encodeURIComponent(courseId)}/legacy/${encodeURIComponent(lesson.id)}`} /></section>}
      {summaryAssets.length > 0 && <nav aria-label="原学习总结">{summaryAssets.map(asset => <p key={asset.id}><Link to={`/learn/courses/${encodeURIComponent(courseId)}/legacy/${encodeURIComponent(asset.id)}`}>{asset.label}</Link></p>)}</nav>}
      {details.activities.length === 0 && !lesson && <p className="muted">暂无保存的学习正文</p>}
    </>}
  </section>;
}
