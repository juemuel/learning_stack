import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { LearningHomeDTO } from "../../shared/learning-home-contracts.js";
import { createLearningHomeClient, type LearningHomeClient } from "../api/learning-home-client.js";

export function LearningHomePage({ client: clientProp }: { client?: Pick<LearningHomeClient, "home"> }) {
  const [client] = useState(() => clientProp ?? createLearningHomeClient());
  const [home, setHome] = useState<LearningHomeDTO | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [focus, setFocus] = useState<"learn" | "review">("learn");
  useEffect(() => {
    let stale = false;
    setError(false);
    setHome(null);
    client.home().then(value => { if (!stale) setHome(value); }).catch(() => { if (!stale) setError(true); });
    return () => { stale = true; };
  }, [client, reload]);

  const courses = home?.courses ?? [];
  const libraryCourses = home?.library?.courses ?? [];
  const due = courses.reduce((sum, course) => sum + (course.review?.due ?? 0), 0);
  const wrong = courses.reduce((sum, course) => sum + (course.review?.wrongAnswerOpen ?? 0), 0);
  const reviewIncomplete = courses.some(course => course.review === null);
  const incomplete = reviewIncomplete || courses.some(course => course.progress === null) || home?.coursesUnavailable || home?.library?.unavailable;
  const reviewCourses = courses.filter(course => (course.review?.due ?? 0) > 0);
  const retry = <button type="button" className="button secondary" onClick={() => setReload(value => value + 1)}>重新读取</button>;

  const learningSection = <section className="daily-section" key="learn" aria-labelledby="daily-learn-heading">
    <div className="daily-section-heading"><h2 id="daily-learn-heading">接着学</h2><Link to="/learn/courses">全部课程 →</Link></div>
    <div className="daily-course-grid">
      {courses.map(course => <article className="daily-course-card" key={course.courseId}>
        <p className="daily-eyebrow">{course.title}</p>
        <h3>{course.nextChapter?.title ?? (course.progress === null ? "学习进度暂不可读" : course.progress.total === 0 ? "暂无可学章节" : "已完成全部章节")}</h3>
        {course.progress !== null && <>
          <p className="muted">已完成 {course.progress.completed} / {course.progress.total} 章</p>
          <progress aria-label={`${course.title} 章节完成进度`} role="progressbar" aria-valuenow={course.progress.completed}
            aria-valuemin={0} aria-valuemax={course.progress.total || 1} value={course.progress.completed} max={course.progress.total || 1}/>
        </>}
        {course.nextChapter ? <>
          <p className="muted">{course.nextChapter.ready ? "从当前章节继续，保留已有学习进度。" : "内容尚未就绪，请到课程总览查看准备状态。"}</p>
          <Link className="button" aria-label={`${course.nextChapter.ready ? "继续学习" : "查看准备状态"}：${course.nextChapter.title}`}
            to={course.nextChapter.ready ? `/learn/courses/${encodeURIComponent(course.courseId)}/versions/${encodeURIComponent(course.nextChapter.blueprintId)}` : `/learn/courses/${encodeURIComponent(course.courseId)}`}>
            {course.nextChapter.ready ? "继续学习" : "查看准备状态"} →
          </Link>
        </> : <Link className="button secondary" to={`/learn/courses/${encodeURIComponent(course.courseId)}`}>查看课程</Link>}
      </article>)}
    </div>
  </section>;

  const reviewSection = <section className="daily-section" key="review" aria-labelledby="daily-review-heading">
    <div className="daily-section-heading"><h2 id="daily-review-heading">到期复习</h2><Link to="/learn/mistakes">查看误区档案 →</Link></div>
    {reviewCourses.length === 0 ? <p className="daily-empty">{reviewIncomplete ? "复习数据尚未读取完整，可以重新读取。" : "当前没有到期复习。继续学习，完成章节后会自动安排复习。"}</p> :
      <ul className="daily-review-list">{reviewCourses.map(course => <li key={course.courseId}>
        <div><strong>{course.title}</strong><p className="muted">{course.review!.due} 题到期 · 按现有复习计划巩固</p></div>
        <Link className="button secondary" aria-label={`复习 ${course.title}（${course.review!.due} 题到期）`}
          to={`/review/courses/${encodeURIComponent(course.courseId)}/sessions/review`}>开始复习 →</Link>
      </li>)}</ul>}
  </section>;

  return <section className="daily-home">
    <header className="daily-page-heading"><p className="daily-eyebrow">LEARNING STUDIO · 每一步都算数</p><h1>今日学习</h1><p className="muted">接着上次的进度，给需要巩固的内容留一点时间。</p><Link className="daily-library-link" to="/learn/courses">查看全部课程</Link></header>
    {error ? <div className="error-panel" role="alert">暂时无法读取学习安排。{retry}<Link to="/learn/courses">浏览课程</Link></div> : home === null ?
      <p role="status" className="muted">正在整理学习安排…</p> : courses.length === 0 && libraryCourses.length === 0 && !incomplete ?
      <div className="daily-empty"><h2>从一门课程开始</h2><p>还没有已激活的 AI 课程。已有课程与旧版资料可以从课程列表进入。</p><Link className="button" to="/learn/courses">浏览课程</Link> <Link className="button secondary" to="/author/syllabus/new">创建 AI 课程</Link></div> : <>
        {courses.length > 0 && <dl className="daily-metrics">
          <div><dt>学习中的课程</dt><dd>{courses.filter(course => course.nextChapter !== null).length}{courses.some(course => course.progress === null) && <small> · 已读取</small>}</dd></div>
          <div><dt>到期复习</dt><dd>{reviewIncomplete && <small>至少 </small>}{due}<small> 题</small></dd></div>
          <div><dt>待巩固错题</dt><dd>{reviewIncomplete && <small>至少 </small>}{wrong}<small> 题</small></dd></div>
        </dl>}
        {incomplete && <div className="daily-notice" role="status">部分数据暂不可用，已保留可读取的学习安排；统计仅包含已读取数据。{retry}</div>}
        {courses.length > 0 && <><div className="daily-focus" role="group" aria-label="本次学习重点"><span>这次想先</span>
          <button type="button" aria-pressed={focus === "learn"} onClick={() => setFocus("learn")}>继续学习</button>
          <button type="button" aria-pressed={focus === "review"} onClick={() => setFocus("review")}>优先复习</button>
        </div>
        {focus === "learn" ? [learningSection, reviewSection] : [reviewSection, learningSection]}
        </>}
        {libraryCourses.length > 0 && <section className="daily-section" aria-labelledby="daily-library-heading">
          <div className="daily-section-heading"><h2 id="daily-library-heading">已有课程与旧版资料</h2></div>
          <p className="muted">原有资料仍在这里，保留原课程入口。</p>
          <ul className="daily-review-list">{libraryCourses.map(course => <li key={course.courseId}>
            <div><strong>{course.title}</strong><p className="muted">旧版资料 · 只读浏览</p></div>
            <Link className="button secondary" aria-label={`打开课程：${course.title}`} to={`/learn/courses/${encodeURIComponent(course.courseId)}`}>打开课程 →</Link>
          </li>)}</ul>
        </section>}
      </>}
  </section>;
}
