import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { LearningHomeCourse, MistakeArchiveEntry } from "../../shared/learning-home-contracts.js";
import { createLearningHomeClient, type LearningHomeClient } from "../api/learning-home-client.js";

interface CourseArchive { course: LearningHomeCourse; entries: MistakeArchiveEntry[] | null }
const date = (value: string) => new Date(value).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });

export function MistakeArchivePage({ client: clientProp }: { client?: LearningHomeClient }) {
  const [client] = useState(() => clientProp ?? createLearningHomeClient());
  const [archives, setArchives] = useState<CourseArchive[] | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [courseFilter, setCourseFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("open");
  useEffect(() => {
    let stale = false;
    setArchives(null);
    setError(false);
    void client.home().then(async home => {
      const results = await Promise.allSettled(home.courses.map(course => client.mistakes(course.courseId)));
      if (!stale) setArchives(home.courses.map((course, index) => {
        const result = results[index]!;
        return { course, entries: result.status === "fulfilled" ? result.value.entries : null };
      }));
    }).catch(() => { if (!stale) setError(true); });
    return () => { stale = true; };
  }, [client, reload]);

  const allEntries = (archives ?? []).flatMap(archive => (archive.entries ?? []).map(entry => ({ entry, course: archive.course })));
  const entries = allEntries.filter(({ course, entry }) => (courseFilter === "all" || course.courseId === courseFilter) &&
    (statusFilter === "all" || (statusFilter === "mastered" ? entry.status === "mastered" : entry.status !== "mastered")));
  const failed = (archives ?? []).filter(archive => archive.entries === null);
  const retry = <button type="button" className="button secondary" onClick={() => setReload(value => value + 1)}>重新读取</button>;

  return <section className="mistake-archive">
    <header className="daily-page-heading"><p className="daily-eyebrow">把卡住的地方，变成下一步</p><h1>误区档案</h1>
      <p className="muted">回看学习中曾答错的原题，以及后来巩固它的过程。记录随章节完成归档。</p></header>
    {error ? <div className="error-panel" role="alert">暂时无法读取误区档案。{retry}</div> : archives === null ?
      <p role="status" className="muted">正在整理错题与复习记录…</p> : <>
        {failed.length > 0 && <div className="daily-notice" role="status"><p>{failed.map(archive => archive.course.title).join("、")} 读取失败，当前档案不完整。</p>{retry}</div>}
        <p className="archive-summary">{allEntries.filter(({ entry }) => entry.status !== "mastered").length} 道待巩固 · {allEntries.filter(({ entry }) => entry.status === "mastered").length} 道已掌握{failed.length > 0 ? "（已读取部分）" : ""}</p>
        <div className="archive-filters">
          <label>课程筛选<select value={courseFilter} onChange={event => setCourseFilter(event.target.value)}><option value="all">全部课程</option>{archives.map(({ course }) => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}</select></label>
          <label>状态筛选<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="open">待巩固</option><option value="mastered">已掌握</option><option value="all">全部状态</option></select></label>
        </div>
        {entries.length === 0 ? <div className="daily-empty"><h2>{failed.length === archives.length && failed.length > 0 ? "档案暂不可读" : "当前没有符合筛选条件的错题"}</h2>
          <p>完成章节后，学习时的错题会自动归档。已掌握的题目可以切换状态查看。</p><Link className="button secondary" to="/learn/courses">前往课程</Link></div> :
          <ul className="archive-list">{entries.map(({ entry, course }) => <li key={`${course.courseId}:${entry.itemId}`} className="archive-card">
            <div className="archive-card-heading"><span className="daily-eyebrow">{course.title}</span><span className={`archive-state ${entry.status === "mastered" ? "is-mastered" : ""}`}>{entry.status === "mastered" ? "已掌握" : entry.status === "needs-review" ? "需要再巩固" : "待复习"}</span></div>
            {entry.question === null ? <h2>原题来源暂不可读，错题记录已保留。</h2> : <>
              <h2>{entry.question.prompt}</h2>
              {entry.question.choices && <ul className="archive-choices">{entry.question.choices.map(choice => <li key={choice.id}>{choice.text}</li>)}</ul>}
            </>}
            <p className="muted">学习时曾答错 · 连续通过 {entry.passStreak} 次 · 归档于 {date(entry.createdAt)}</p>
            <p className="muted">来源章节：{entry.sourceBlueprintId}</p>
            {entry.status !== "mastered" && <p className="muted">下次复习：{date(entry.nextReviewAt)}</p>}
            <details className="archive-history"><summary>复习记录（{entry.history.length} 次检验）</summary>
              {entry.history.length === 0 ? <p className="muted">还没有复习作答记录。首次学习的错误不计为复习次数。</p> : <ol>{entry.history.map((attempt, index) => <li key={index}>
                <span>{date(attempt.sessionStartedAt)} 会话开始</span><strong>{attempt.result === "pass" ? "通过检验" : "发现不足"}</strong>
              </li>)}</ol>}
            </details>
            <div className="archive-actions">
              {entry.question !== null && entry.status !== "mastered" && <Link className="button secondary" to={`/review/courses/${encodeURIComponent(course.courseId)}/sessions/wrong-answer`}>重练本课程错题</Link>}
              <Link to={`/learn/courses/${encodeURIComponent(course.courseId)}`}>查看当前课程 →</Link>
            </div>
          </li>)}</ul>}
        <p className="footnote">“已掌握”沿用题目的复习状态。档案呈现实际作答与复习事实，尚不推断错误原因。</p>
      </>}
  </section>;
}
