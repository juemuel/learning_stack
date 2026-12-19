import {WorkbenchCourseReturn} from "../components/WorkbenchCourseReturn.js";
import { useCallback, useEffect, useRef, useState } from "react";
import {TeachingSections} from "../components/TeachingSections.js";
export {TeachingSections} from "../components/TeachingSections.js";
import {ActivityTeachingView} from "../components/ActivityTeachingView.js";
import {ActivityTutor} from "../components/ActivityTutor.js";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createLearningClient, type LearningClient, type LearningViewDTO, type VersionStatus } from "../api/learning-client.js";


type Phase =
  | { kind: "booting" }
  | { kind: "generating"; jobId: string }
  | { kind: "error"; message: string; stage: "generate" | "session"; jobId?: string }
  | { kind: "learning" }
  | { kind: "done"; nextBlueprintId: string | null };

/** 会话/生成幂等键按 (courseId, blueprintId) 绑定浏览器会话：刷新恢复同一会话/同一生成流。 */
/** Persist an uncertain mutation until a definitive HTTP outcome. Changed payload gets a fresh key. */
function actionKey(sessionId: string, action: string, payload: unknown): string {
  const storageKey = `adaptive-action:${sessionId}:${action}`;
  const signature = JSON.stringify(payload);
  const pending = window.sessionStorage.getItem(storageKey);
  if (pending) {
    const parsed = JSON.parse(pending) as { signature: string; key: string };
    if (parsed.signature === signature) return parsed.key;
  }
  const key = crypto.randomUUID();
  window.sessionStorage.setItem(storageKey, JSON.stringify({ signature, key }));
  return key;
}
function settledAction(sessionId: string, action: string) {
  window.sessionStorage.removeItem(`adaptive-action:${sessionId}:${action}`);
}
function persistedKey(prefix: string, courseId: string, blueprintId: string): string {
  const storageKey = `${prefix}:${courseId}:${blueprintId}`;
  const existing = window.sessionStorage.getItem(storageKey);
  if (existing !== null) return existing;
  const fresh = crypto.randomUUID();
  window.sessionStorage.setItem(storageKey, fresh);
  return fresh;
}

/**
 * 版本学习页（spec §3.1 步骤 7–9 / §8；设计包 C.1）：
 * 快照未生成 → 触发生成并等待（失败受控重试，retry 用新键）→ 建立/恢复 LearningSession →
 * Activity 流（服务端判定答题、断点恢复）→ 全部达标 → 完成版本 → 解锁下一版本。
 * 判定载荷（正确答案/反馈原文库）只经服务端；页面仅持脱敏视图。
 */
/** placement 窄化：{ anchorBlockId } → 该块 id；"activity-end" / 未知形态 → null（按末尾兜底）。 */
/**
 * 学习步骤轨道（design 2026-09-22 §4.1）：多 Activity 版本的全局路径导航。
 * 三态：已完成 ✓（可点回看，滚动定位）/ 当前（高亮）/ 未解锁（仅标题，aria-disabled）。
 */
function ActivityRail({
  activities,
  progress,
  currentActivityId,
  onReview
}: {
  activities: Array<{ id: string; title: string; goal?: string; purpose?: string }>;
  progress: LearningViewDTO["session"]["activityProgress"];
  currentActivityId: string | null;
  onReview?: (activityId: string) => void;
}) {
  return (
    <nav className="version-learning-rail" aria-label="完整活动目录">
      <div className="activity-directory-heading"><h2>本版本学习路线</h2><p>已完成 {progress.filter(entry => entry.state === "completed").length} / {activities.length}</p></div>
      <ul aria-label="学习步骤">
        {activities.map((activity, index) => {
          const entry = progress.find((item) => item.activityId === activity.id);
          const done = entry?.state === "completed";
          const isCurrent = activity.id === currentActivityId;
          if (done) {
            return (
              <li key={activity.id} className="activity-directory-item is-completed">
                <div className="activity-directory-meta"><span>活动 {index + 1}</span><span>已完成</span></div>
                <button
                  type="button"
                  className="rail-done"
                  onClick={() => {
                    onReview?.(activity.id);
                    document.getElementById(activity.id)?.scrollIntoView({ behavior: "smooth" });
                  }}
                >
                  ✓ {activity.title}
                </button>
                {(activity.goal ?? activity.purpose) && <p className="activity-directory-goal">{activity.goal ?? activity.purpose}</p>}
              </li>
            );
          }
          if (isCurrent) {
            return (
              <li key={activity.id} className="activity-directory-item is-current" aria-current="step">
                <div className="activity-directory-meta"><span>活动 {index + 1}</span><span>当前学习</span></div>
                <span className="rail-current">当前 · {activity.title}</span>
                {(activity.goal ?? activity.purpose) && <p className="activity-directory-goal">{activity.goal ?? activity.purpose}</p>}
              </li>
            );
          }
          return (
            <li key={activity.id} className="activity-directory-item">
              <div className="activity-directory-meta"><span>活动 {index + 1}</span><span>未开始</span></div>
              <span className="rail-locked" aria-disabled="true">
                {activity.title}
              </span>
              {(activity.goal ?? activity.purpose) && <p className="activity-directory-goal">{activity.goal ?? activity.purpose}</p>}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Job 失败的可读原因（按真实 errorCode 映射；不再一律归为 AI 不可用）。 */
function generationFailureMessage(job: { errorCode?: string }): string {
  switch (job.errorCode) {
    case "CONTRACT_NOT_APPROVED":
      return "该课程大纲未绑定已确认的课程设计（Contract）。请回课程设计页确认后再生成版本；旧流程创建的课程需重新走一遍「用 AI 创建课程」";
    case "SYLLABUS_CHANGED":
      return "课程大纲已更新，请刷新页面后重试";
    case "QUALITY_GATE_FAILED":
      return "AI 生成的内容未通过质量检查，请重试";
    case "SCHEMA_FAILED":
      return "AI 生成的内容结构不符合要求，请重试";
    default:
      return "AI 服务暂时不可用，请重试";
  }
}

export function VersionLearningPage({ client: clientProp }: { client?: LearningClient }) {
  const { courseId = "", blueprintId = "" } = useParams();
  const navigate = useNavigate();
  const [client] = useState<LearningClient>(() => clientProp ?? createLearningClient());
  const [phase, setPhase] = useState<Phase>({ kind: "booting" });
  const [view, setView] = useState<LearningViewDTO | null>(null);
  const [versionDetails, setVersionDetails] = useState<VersionStatus | null>(null);
  /** 已完成活动的回看展开集合（design 2026-09-23 验收裁定：默认折叠，轨道/标题可展开）。 */
  const [expandedCompleted, setExpandedCompleted] = useState<ReadonlySet<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const createSession = useCallback(async (status?: VersionStatus): Promise<LearningViewDTO> => {
    const bindingKey = `adaptive-session:${courseId}:${blueprintId}`;
    const boundSessionId = window.sessionStorage.getItem(bindingKey);
    if (status?.runtimeMode === "adaptive-activity" && status.sessionId && status.runId) {
      // The server's frozen run is authoritative, including completed versions in a fresh tab.
      if (boundSessionId && boundSessionId !== status.sessionId) {
        window.sessionStorage.removeItem(bindingKey);
      }
      const loaded = await client.getLearningView(status.sessionId);
      if (loaded.runtimeMode !== "adaptive-activity"
        || loaded.session.sessionId !== status.sessionId
        || loaded.session.runId !== status.runId) {
        window.sessionStorage.removeItem(bindingKey);
        throw new Error("学习记录身份不一致，请返回课程总览");
      }
      window.sessionStorage.setItem(bindingKey, status.sessionId);
      return loaded;
    }
    if (boundSessionId) {
      try { return await client.getLearningView(boundSessionId); }
      catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        window.sessionStorage.removeItem(bindingKey);
      }
    }
    const sessionKey = persistedKey("sb-learn-key", courseId, blueprintId);
    const result = await client.createSession(courseId, blueprintId, sessionKey);
    const loaded = await client.getLearningView(result.session.sessionId);
    if (loaded.runtimeMode === "adaptive-activity") window.sessionStorage.setItem(bindingKey, result.session.sessionId);
    return loaded;
  }, [client, courseId, blueprintId]);

  useEffect(() => {
    let stale = false;
    const boot = async (): Promise<void> => {
      try {
        let versionStatus: VersionStatus | undefined;
        // 主线顺序解锁预检：存在更早未完成版本时，不触发昂贵的真实生成，
        // 直接给出可读引导（服务端在建会话层同样强制此规则）。
        try {
          const statuses = await client.versionStatuses(courseId);
          const index = statuses.versions.findIndex((v) => v.blueprintId === blueprintId);
          versionStatus = statuses.versions[index];
          if (!stale) setVersionDetails(versionStatus ?? null);
          if (versionStatus === undefined) {
            if (!stale) setPhase({ kind: "error", message: "当前大纲中不存在该版本", stage: "session" });
            return;
          }
          if (versionStatus?.completed) {
            if (!stale) navigate(`/learn/courses/${courseId}/versions/${blueprintId}/details`, { replace: true });
            return;
          }
          const earlierIncomplete = statuses.versions.slice(0, Math.max(index, 0)).find((v) => !v.completed);
          if (earlierIncomplete !== undefined) {
            if (!stale) {
              setPhase({
                kind: "error",
                message: `需先完成 ${earlierIncomplete.blueprintId}（${earlierIncomplete.title}）才能开始本版本；主线按顺序解锁。`,
                stage: "generate"
              });
            }
            return;
          }
        } catch {
          // Completion must be known before any session mutation, including old completed URLs.
          if (!stale) setPhase({ kind: "error", message: "无法确认版本状态，请返回课程总览后重试", stage: "session" });
          return;
        }
        const view = await createSession(versionStatus);
        if (!stale) {
          setView(view);
          setPhase({ kind: "learning" });
        }
      } catch (error) {
        if (stale) return;
        if (error instanceof ApiError && error.status === 404) {
          // 2026-09-24 预生成：学习页不触发、不轮询——一次性读取版本状态并展示引导
          try {
            const statuses = await client.versionStatuses(courseId);
            const status = statuses.versions.find((v) => v.blueprintId === blueprintId);
            if (status === undefined) {
              setPhase({ kind: "error", message: "当前大纲中不存在该版本", stage: "generate" });
              return;
            }
            if (status.generationStatus === "queued" || status.generationStatus === "running") {
              setPhase({ kind: "error", message: "内容正在后台生成，请稍后从课程总览进入。", stage: "generate" });
            } else if (status.generationStatus === "failed") {
              setPhase({
                kind: "error",
                message: `内容生成失败${status.generationErrorCode === undefined ? "" : `（${status.generationErrorCode}）`}；请返回课程总览重试。`,
                stage: "generate"
              });
            } else if (status.generationStatus === "recovery-required") {
              setPhase({ kind: "error", message: "生成结果无法安全恢复，已保留证据等待管理员处理。", stage: "generate" });
            } else {
              setPhase({ kind: "error", message: "该版本尚未开始生成；请返回课程总览发起。", stage: "generate" });
            }
          } catch {
            setPhase({ kind: "error", message: "版本状态不可用，请返回课程总览。", stage: "generate" });
          }
          return;
        }
        setPhase({ kind: "error", message: error instanceof Error ? error.message : "加载失败", stage: "session" });
      }
    };
    void boot();
    return () => {
      stale = true;
    };
  }, [courseId, blueprintId, client, createSession, navigate]);

  // Reading and polling only refresh GET. They never allocate jobs or retry failed providers.
  useEffect(() => {
    if (view?.runtimeMode !== "adaptive-activity" || phase.kind !== "learning") return;
    const nextSlot = view.slots.find(slot => slot.state !== "completed");
    if (view.session.endedAt !== null || (view.slots.length > 0 && !nextSlot) || view.completion?.status === "pending") return;
    const awaitingPublication = view.generation.status === "succeeded" && !nextSlot?.ready;
    if (view.generation.status !== "queued" && view.generation.status !== "running" && !awaitingPublication) return;
    let stale = false;
    const timer = window.setInterval(() => {
      void client.getLearningView(view.session.sessionId).then(next => {
        if (!stale) setView(next);
      }).catch(error => { if (!stale) setActionError(error instanceof Error ? error.message : "状态读取失败"); });
    }, 1000);
    return () => { stale = true; window.clearInterval(timer); };
  }, [client, view, phase.kind]);

  // ---- 渲染分支 ----

  if (phase.kind === "booting") {
    return (
      <section className="version-learning">
      <Link to={`/learn/courses/${courseId}`} className="back-link">
        ← 返回课程总览
      </Link>
        <p className="muted" role="status">正在加载…</p>
      </section>
    );
  }

  if (phase.kind === "error") {
    return (
      <section className="version-learning">
      <Link to={`/learn/courses/${courseId}`} className="back-link">
        ← 返回课程总览
      </Link>
        <h1>开始学习</h1>
        <div className="error-panel" role="alert">
          <span>
            {phase.stage === "generate" ? "生成失败：" : "加载失败："}
            {phase.message}
          </span>
          <button type="button" className="button secondary" onClick={() => window.location.reload()}>
            重新加载
          </button>
          {phase.stage === "generate" && (
            <Link to={`/learn/courses/${courseId}`} className="button secondary">
              返回课程总览
            </Link>
          )}
        </div>
      </section>
    );
  }

  if (phase.kind === "done") {
    return (
      <section className="version-learning">
      <Link to={`/learn/courses/${courseId}`} className="back-link">
        ← 返回课程总览
      </Link>
        <h1>版本完成 🎉</h1>
        <p className="page-meta">
          {blueprintId} 已全部达成。主线立即解锁下一版本；错题与到期复习已就绪。
        </p>
        <p>
          {phase.nextBlueprintId !== null && (
            <Link className="button" to={`/learn/courses/${courseId}/versions/${phase.nextBlueprintId}`}>
              开始下一版本 {phase.nextBlueprintId}
            </Link>
          )}
          <Link className="button secondary" to={`/review/courses/${courseId}`}>
            去复习
          </Link>
          <Link className="button secondary" to={`/learn/courses/${courseId}/versions/${blueprintId}/details`}>
            查看本章学习证据
          </Link>
          <Link className="button secondary" to={`/author/syllabus/${courseId}`}>
            返回课程大纲
          </Link>
        </p>
      </section>
    );
  }

  // ---- learning ----
  const learningView = view as LearningViewDTO;
  const completedCount = learningView.session.activityProgress.filter((entry) => entry.state === "completed").length;
  const currentActivity =
    learningView.session.activityProgress.find((entry) => entry.state !== "completed") === undefined
      ? null
      : learningView.activities.find(
          (activity) =>
            learningView.session.activityProgress.find((entry) => entry.activityId === activity.id)?.state !== "completed"
        ) ?? null;

  const adaptive = learningView.runtimeMode === "adaptive-activity";
  const plannedActivities = adaptive ? learningView.slots.map(slot => ({ ...slot, id: slot.slotId })) : learningView.activities;
  const allCompleted = adaptive
    ? learningView.slots.length > 0 && learningView.slots.every(slot => slot.state === "completed")
    : currentActivity === null;
  const completionPending = adaptive && learningView.completion?.status === "pending";
  const multiActivity = plannedActivities.length > 1;
  const showDirectory = adaptive ? plannedActivities.length > 0 : multiActivity;
  const awaitingPublication = adaptive && learningView.generation.status === "succeeded"
    && !allCompleted && currentActivity === null;
  const sourceFor = (activityId: string) => adaptive
    ? learningView.activitySources.find(entry => entry.activityId === activityId)?.source.activitySnapshotId
    : undefined;
  const tutorSourceFor = (activityId: string) => learningView.runtimeMode === "adaptive-activity"
    ? sourceFor(activityId) : learningView.session.snapshotId;
  const mutate = async (action: string, payload: unknown, operation: (key: string) => Promise<void>) => {
    if (actionBusy) return;
    setActionBusy(true); setActionError(null);
    const sessionId = learningView.session.sessionId;
    try {
      await operation(actionKey(sessionId, action, payload));
      settledAction(sessionId, action);
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) settledAction(sessionId, action);
      setActionError(error instanceof Error ? error.message : "操作失败");
    } finally { setActionBusy(false); }
  };
  const finishActivity = (activityId: string) => mutate(`complete:${activityId}`, sourceFor(activityId), async key => {
    const activitySnapshotId = sourceFor(activityId);
    if (adaptive && !activitySnapshotId) throw new Error("内容来源缺失，请刷新后重试");
    await client.completeActivity(learningView.session.sessionId, activityId, activitySnapshotId ? { key, activitySnapshotId } : undefined);
    setView(await client.getLearningView(learningView.session.sessionId));
  });

  return (
    <section className="version-learning"><WorkbenchCourseReturn courseId={courseId??""}/>
      <Link to={`/learn/courses/${courseId}`} className="back-link">
        ← 返回课程总览
      </Link>
      <header className="version-learning-heading">
        <p className="version-learning-eyebrow">{blueprintId} · {completionPending ? "完成收尾中" : learningView.session.endedAt !== null ? "已完成" : "学习中"}</p>
        <h1>{adaptive ? versionDetails?.title ?? blueprintId : blueprintId} · {completionPending ? "完成收尾中" : learningView.session.endedAt !== null ? "已完成" : "学习中"}</h1>
        {versionDetails?.learningGoal && <p className="version-learning-goal"><strong>本版本目标</strong><span>{versionDetails.learningGoal}</span></p>}
      </header>
      {multiActivity && (
        <p className="page-meta">
          进度：{completedCount}/{plannedActivities.length} 个活动已完成
        </p>
      )}
      {actionError && <p role="alert" className="error-panel">{actionError}</p>}
      {adaptive && !allCompleted && (
        <div className="adaptive-generation" aria-live="polite">
          {(learningView.generation.status === "queued" || learningView.generation.status === "running" || awaitingPublication) && <p role="status">正在生成下一步骤，请稍候。已完成内容可以回看。</p>}
          {learningView.generation.status === "failed" && <p role="alert">下一步骤生成失败：{generationFailureMessage(learningView.generation)}</p>}
          {learningView.generation.status === "recovery-required" && <p role="alert">生成结果无法安全恢复，已保留证据等待管理员处理。</p>}
          {(learningView.generation.status === "failed" || learningView.generation.status === "not-started" || awaitingPublication) && <button type="button" className="button secondary" disabled={actionBusy} onClick={() => void mutate("continue", null, async key => {
            if (!client.continueRun) throw new Error("继续接口不可用");
            await client.continueRun(learningView.session.sessionId, key);
            setView(await client.getLearningView(learningView.session.sessionId));
          })}>{learningView.generation.status === "failed" ? "重试生成下一步骤" : "继续生成"}</button>}
        </div>
      )}
      <div className="version-learning-body">
        {showDirectory && (
          <ActivityRail
            activities={plannedActivities}
            progress={learningView.session.activityProgress}
            currentActivityId={currentActivity?.id ?? null}
            onReview={(activityId) =>
              setExpandedCompleted((prev) => new Set([...prev, activityId]))
            }
          />
        )}

      <div className="version-learning-content">
      {learningView.activities.map((activity) => {
        const entry = learningView.session.activityProgress.find((item) => item.activityId === activity.id);
        const isCurrent = currentActivity !== null && currentActivity.id === activity.id;
        const isDone = entry?.state === "completed";
        if (!isCurrent && !isDone) return null;
        const reviewExpanded = expandedCompleted.has(activity.id);
        if (isDone) {
          // 已完成活动：默认折叠为标题行（2026-09-23 验收裁定）；
          // 「展开回看」显示内容块（不渲染题目，现状口径）；轨道 ✓ 点击会展开并滚动定位。
          return (
            <div key={activity.id} id={activity.id} className="version-learning-activity activity-done">
              <h2>
                {activity.title} <span className="muted">{activity.id} · 已完成</span>
                <button
                  type="button"
                  className="button secondary activity-review-toggle"
                  aria-expanded={reviewExpanded}
                  onClick={() =>
                    setExpandedCompleted((prev) => {
                      const next = new Set(prev);
                      if (reviewExpanded) next.delete(activity.id);
                      else next.add(activity.id);
                      return next;
                    })
                  }
                >
                  {reviewExpanded ? "收起回看" : "展开回看"}
                </button>
              </h2>
              {reviewExpanded && (
                <ActivityTutor sessionId={learningView.session.sessionId} activityId={activity.id} sourceId={tutorSourceFor(activity.id)!}>
                  <p className="muted">{activity.purpose}</p>
                  <div>
                    <TeachingSections blocks={activity.contentBlocks} />
                  </div>
                  <p className="muted" role="status">
                    ✓ 本活动已完成
                  </p>
                </ActivityTutor>
              )}
            </div>
          );
        }
        return (
          <div key={activity.id} id={activity.id} className="version-learning-activity">
            <h2>
              {activity.title} <span className="muted">{activity.id}</span>
            </h2>
            <p className="muted">{activity.purpose}</p>

            {isCurrent && (
              <ActivityTutor sessionId={learningView.session.sessionId} activityId={activity.id} sourceId={tutorSourceFor(activity.id)!}>
                <ActivityQuestions
                  activity={activity}
                  questions={learningView.questions}
                  attempts={learningView.session.attempts}
                  client={client}
                  sessionId={learningView.session.sessionId}
                  activitySnapshotId={sourceFor(activity.id)}
                  adaptive={adaptive}
                  onRefresh={async () => {
                    setView(await client.getLearningView(learningView.session.sessionId));
                  }}
                />
                {activity.completionRule.type === "content-read" && (
                  <button
                    type="button"
                    className="button"
                    disabled={actionBusy}
                    onClick={() => void finishActivity(activity.id)}
                  >
                    我已读完，继续
                  </button>
                )}
                {activity.completionRule.type === "review-checkpoint" && (
                  <button
                    type="button"
                    className="button"
                    disabled={actionBusy}
                    onClick={() => void finishActivity(activity.id)}
                  >
                    完成检查点
                  </button>
                )}
              </ActivityTutor>
            )}
          </div>
        );
      })}

      {completionPending && <div className="adaptive-generation" aria-live="polite">
        <p role="status">活动已完成，课程进度、复习或下一版本仍需收尾。</p>
        <button type="button" className="button" disabled={actionBusy} onClick={() => void mutate("continue", null, async key => {
          if (!client.continueRun) throw new Error("继续接口不可用");
          await client.continueRun(learningView.session.sessionId, key);
          setView(await client.getLearningView(learningView.session.sessionId));
        })}>继续完成收尾</button>
      </div>}
      {learningView.session.endedAt !== null && !completionPending && <p role="status">本版本已完成并归档。<Link to={`/review/courses/${courseId}`}>去复习</Link>{" · "}<Link to={`/learn/courses/${courseId}/versions/${blueprintId}/details`}>查看本章学习证据</Link></p>}
      {allCompleted && learningView.session.endedAt === null && !completionPending && (
        <div>
          <h2>本版本全部活动已达成</h2>
          <button type="button" className="button" disabled={actionBusy} onClick={() => void mutate("complete-version", null, async key => {
            const result = await client.completeVersion(learningView.session.sessionId, adaptive ? key : undefined);
            if (adaptive) {
              const refreshed = await client.getLearningView(learningView.session.sessionId);
              setView(refreshed);
              if (refreshed.runtimeMode === "adaptive-activity" && refreshed.completion?.status === "pending") return;
            }
            setPhase({ kind: "done", nextBlueprintId: result.nextBlueprintId });
          })}>
            完成本版本
          </button>
        </div>
      )}
      </div>
      </div>
    </section>
  );
}

/** 活动（activity-end）题目区：提交 → 服务端判定 → 即时反馈；required 全对自动完成。 */
/**
 * 当前活动渲染器（design 2026-09-22 §5）：内容块逐块渲染，锚点题（placement={anchorBlockId}）
 * 就地插在其锚定块之后（同锚多题按 order），activity-end 题渲染在全部块之后。
 * 作答/反馈/忙碌状态在整个活动内共享——锚点题与收尾题可交替作答。
 */
function ActivityQuestions({
  activity,
  questions,
  attempts,
  client,
  sessionId,
  activitySnapshotId,
  adaptive,
  onRefresh
}: {
  activity: LearningViewDTO["activities"][number];
  questions: LearningViewDTO["questions"];
  attempts: LearningViewDTO["session"]["attempts"];
  client: LearningClient;
  sessionId: string;
  activitySnapshotId?: string;
  adaptive: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [localAnswers, setLocalAnswers] = useState<Record<string, unknown>>({});
  const [outcome, setOutcome] = useState<Record<string, { result: string; feedback: string; judgedBy?: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 已有正确记录的 binding：显示达成状态
  const satisfiedBindings = new Set(
    attempts.filter((attempt) => attempt.result === "correct" && attempt.activityId === activity.id).map((attempt) => attempt.bindingId)
  );

  const submit=async(bindingId:string)=>{
                    if (busy !== null) return;
                    const binding=activity.questionBindings.find(entry=>entry.bindingId===bindingId);
                    const question=questions.find(entry=>entry.id===binding?.questionId);
                    if(!binding||!question)return;
                    setBusy(binding.bindingId); setError(null);
                    const action = `attempt:${activity.id}:${binding.bindingId}`;
                    try {
                      const answer =
                        question.type === "self-check"
                          ? adaptive ? "pass" : { selfAssessment: "done" }
                          : question.type === "recall-prompt"
                            ? adaptive ? (localAnswers[binding.bindingId] ?? "") : { recalled: true }
                            : localAnswers[binding.bindingId];
                      if (adaptive && !activitySnapshotId) throw new Error("内容来源缺失，请刷新后重试");
                      const outcome = await client.submitAttempt(sessionId, binding.bindingId, answer,
                        activitySnapshotId ? { key: actionKey(sessionId, action, { answer, activitySnapshotId }), activitySnapshotId } : undefined);
                      settledAction(sessionId, action);
                      setOutcome((prev) => ({
                        ...prev,
                        [binding.bindingId]: { result: outcome.result, feedback: outcome.feedback, judgedBy: outcome.judgedBy }
                      }));
                      if (outcome.activityCompleted) await onRefresh();
                    } catch (error) {
                      if (error instanceof ApiError && error.status >= 400 && error.status < 500) settledAction(sessionId, action);
                      setError(error instanceof Error ? error.message : "网络请求失败");
                    } finally {
                      setBusy(null);
                    }
  };
  return <ActivityTeachingView activity={activity} questions={questions} answers={localAnswers} outcomes={outcome} satisfiedBindings={satisfiedBindings} busyBindingId={busy} error={error} allowRecall={adaptive} onAnswerChange={(bindingId,answer)=>setLocalAnswers(prev=>({...prev,[bindingId]:answer}))} onSubmit={bindingId=>{void submit(bindingId);}}/>;
}
