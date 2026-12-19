import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { createReviewClient, type ReviewClient, type ReviewMasteryVersion, type ReviewSummary } from "../api/review-client.js";

/**
 * 课程复习页（spec §7）：队列摘要 + 两个入口。「开始复习」只含到期项；
 * 「错题重练」不受到期约束（origin wrong-answer 且未 mastered）。入口在无对应项时禁用。
 */
export function ReviewCoursePage({ client: clientProp }: { client?: ReviewClient }) {
  const { courseId = "" } = useParams();
  const [client] = useState(() => clientProp ?? createReviewClient());
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [mastery, setMastery] = useState<ReviewMasteryVersion[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    client
      .summary(courseId)
      .then((data) => {
        if (!stale) setSummary(data);
      })
      .catch((error) => {
        if (!stale) setLoadError(error instanceof Error ? error.message : "加载失败");
      });
    client
      .mastery(courseId)
      .then((data) => {
        if (!stale) setMastery(data.versions);
      })
      .catch(() => {
        if (!stale) setMastery([]);
      });
    return () => {
      stale = true;
    };
  }, [courseId, client, reloadKey]);

  if (loadError !== null) {
    return (
      <section className="review-course">
        <div className="error-panel" role="alert">
          <span>{loadError}</span>
          <button type="button" className="button secondary" onClick={() => setReloadKey((value) => value + 1)}>
            重试
          </button>
        </div>
      </section>
    );
  }
  if (summary === null) {
    return (
      <section className="review-course">
        <p className="muted" role="status">加载中…</p>
      </section>
    );
  }

  const dueOpen = summary.due > 0;
  const wrongOpen = summary.wrongAnswerOpen > 0;

  return (
    <section className="review-course">
      <h1>复习</h1>
      <p className="page-meta">课程 ID：{courseId}</p>

      <dl>
        <dt>到期复习</dt>
        <dd>{summary.due} 题</dd>
        <dt>进行中</dt>
        <dd>{summary.pending} 题</dd>
        <dt>待巩固</dt>
        <dd>{summary.needsReview} 题</dd>
        <dt>已掌握</dt>
        <dd>{summary.mastered} 题</dd>
        <dt>可重练错题</dt>
        <dd>{summary.wrongAnswerOpen} 题</dd>
      </dl>

      <p>
        {dueOpen ? (
          <Link className="button" to={`/review/courses/${courseId}/sessions/review`}>
            开始复习（{summary.due} 题到期）
          </Link>
        ) : (
          <button type="button" className="button" disabled title="暂无到期复习项">
            开始复习
          </button>
        )}{" "}
        {wrongOpen ? (
          <Link className="button secondary" to={`/review/courses/${courseId}/sessions/wrong-answer`}>
            错题重练（{summary.wrongAnswerOpen} 题）
          </Link>
        ) : (
          <button type="button" className="button secondary" disabled title="暂无可重练的错题">
            错题重练
          </button>
        )}
      </p>

      {mastery !== null && mastery.length > 0 && (
        <div>
          <h2>按版本掌握分布</h2>
          <ul>
            {mastery.map((version) => (
              <li key={version.blueprintId}>
                {version.blueprintId}：掌握 {version.mastered}/{version.total} · 待复习 {version.needsReview}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p>
        <Link className="button secondary" to={`/author/syllabus/${courseId}`}>
          返回课程大纲
        </Link>
      </p>
    </section>
  );
}
