import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { TeachingFormula, TeachingText } from "../components/TeachingFormula.js";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createLearningClient, type LearningClient, type LearningViewDTO, type VersionStatus } from "../api/learning-client.js";
import type { ContentBlock } from "../../shared/version-contracts.js";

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

/** ContentBlock 渲染（MVP 公共 5 类 + 领域 5 类；布局由样式层决定，spec §7.3/§10）。 */
function ContentBlockView({ block }: { block: ContentBlock }) {
  switch (block.type) {
    case "heading":
      return block.level === 1 ? <h3><TeachingText text={block.text} /></h3> : <h4><TeachingText text={block.text} /></h4>;
    case "prose":
      return (
        <>
          {block.paragraphs.map((paragraph, index) => (
            <p key={index}><TeachingText text={paragraph} /></p>
          ))}
        </>
      );
    case "list":
      return block.ordered ? (
        <ol>
          {block.items.map((item, index) => (
            <li key={index}><TeachingText text={item} /></li>
          ))}
        </ol>
      ) : (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}><TeachingText text={item} /></li>
          ))}
        </ul>
      );
    case "callout":
      return (
        <p className={`teaching-callout teaching-callout-${block.tone}`} role="note">
          <TeachingText text={block.text} />
        </p>
      );
    case "quote":
      return (
        <blockquote>
          <TeachingText text={block.text} />
          {block.source !== undefined && <span className="muted"> —— {block.source}</span>}
        </blockquote>
      );
    case "code":
      return (
        <pre>
          <code>{block.code}</code>
        </pre>
      );
    case "table":
      return <div className="teaching-table-scroll" tabIndex={0} role="region" aria-label="教学表格"><table>
        <thead><tr>{block.headers.map((header, index) => <th key={index} scope="col"><TeachingText text={header} /></th>)}</tr></thead>
        <tbody>{block.rows.map((row, index) => <tr key={index}>{row.map((cell, col) => <td key={col}><TeachingText text={cell} /></td>)}</tr>)}</tbody>
      </table></div>;
    case "formula":
      return <TeachingFormula latex={block.latex} />;
    case "image":
      return <img src={block.assetRef} alt={block.alt} />;
    case "summary":
      return (
        <ul>
          {block.points.map((point, index) => (
            <li key={index}><TeachingText text={point} /></li>
          ))}
        </ul>
      );
    case "divider":
      return <hr />;
    case "vocabulary-grid":
      return (
        <dl>
          {block.entries.map((entry, index) => (
            <div key={index}>
              <dt>
                {entry.term}
                {entry.reading !== undefined && <span className="muted">（{entry.reading}）</span>}
              </dt>
              <dd>{entry.meaning}</dd>
            </div>
          ))}
        </dl>
      );
    case "kana-grid":
      return (
        <dl>
          {block.cells.map((cell, index) => (
            <div key={index}>
              <dt>{cell.kana}</dt>
              <dd>{cell.romaji}</dd>
            </div>
          ))}
        </dl>
      );
    case "grammar-pattern":
      return (
        <div>
          <p>
            <strong>{block.pattern}</strong>
          </p>
          <p>{block.explanation}</p>
          <ul>
            {block.examples.map((example, index) => (
              <li key={index}>{example}</li>
            ))}
          </ul>
        </div>
      );
    case "dialogue-table":
      return (
        <ul>
          {block.lines.map((line, index) => (
            <li key={index}>
              <strong>{line.speaker}：</strong>
              {line.text}
            </li>
          ))}
        </ul>
      );
    case "reading-passage":
      return (
        <section>
          {block.title !== undefined && <h4>{block.title}</h4>}
          {block.paragraphs.map((paragraph, index) => (
            <p key={index}><TeachingText text={paragraph} /></p>
          ))}
        </section>
      );
    default:
      return null;
  }
}

/** Heading boundaries create presentation sections within an Activity, never new steps. */
export function TeachingSections({ blocks, afterBlock }: { blocks: ContentBlock[]; afterBlock?: (block: ContentBlock) => ReactNode }) {
  const groups: ContentBlock[][] = [];
  for (const block of blocks) {
    if (block.type === "heading" || groups.length === 0) groups.push([]);
    groups[groups.length - 1]!.push(block);
  }
  return <div className="teaching-sections">{groups.map(group => {
    const content = group.map(block => <Fragment key={block.blockId}><ContentBlockView block={block} />{afterBlock?.(block)}</Fragment>);
    return group.some(block => block.type !== "heading")
      ? <section className="teaching-section" key={group[0]!.blockId}>{content}</section>
      : <Fragment key={group[0]!.blockId}>{content}</Fragment>;
  })}</div>;
}

/**
 * 版本学习页（spec §3.1 步骤 7–9 / §8；设计包 C.1）：
 * 快照未生成 → 触发生成并等待（失败受控重试，retry 用新键）→ 建立/恢复 LearningSession →
 * Activity 流（服务端判定答题、断点恢复）→ 全部达标 → 完成版本 → 解锁下一版本。
 * 判定载荷（正确答案/反馈原文库）只经服务端；页面仅持脱敏视图。
 */
/** placement 窄化：{ anchorBlockId } → 该块 id；"activity-end" / 未知形态 → null（按末尾兜底）。 */
function anchorBlockIdOf(placement: unknown): string | null {
  if (placement !== null && typeof placement === "object" && "anchorBlockId" in placement) {
    const value = (placement as { anchorBlockId?: unknown }).anchorBlockId;
    return typeof value === "string" ? value : null;
  }
  return null;
}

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
  activities: Array<{ id: string; title: string }>;
  progress: LearningViewDTO["session"]["activityProgress"];
  currentActivityId: string | null;
  onReview?: (activityId: string) => void;
}) {
  return (
    <nav className="version-learning-rail">
      <ul aria-label="学习步骤">
        {activities.map((activity) => {
          const entry = progress.find((item) => item.activityId === activity.id);
          const done = entry?.state === "completed";
          const isCurrent = activity.id === currentActivityId;
          if (done) {
            return (
              <li key={activity.id}>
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
              </li>
            );
          }
          if (isCurrent) {
            return (
              <li key={activity.id}>
                <span className="rail-current">当前 · {activity.title}</span>
              </li>
            );
          }
          return (
            <li key={activity.id}>
              <span className="rail-locked" aria-disabled="true">
                {activity.title}
              </span>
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
  const awaitingPublication = adaptive && learningView.generation.status === "succeeded"
    && !allCompleted && currentActivity === null;
  const sourceFor = (activityId: string) => adaptive
    ? learningView.activitySources.find(entry => entry.activityId === activityId)?.source.activitySnapshotId
    : undefined;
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
    <section className="version-learning">
      <Link to={`/learn/courses/${courseId}`} className="back-link">
        ← 返回课程总览
      </Link>
      <h1>{blueprintId} · {completionPending ? "完成收尾中" : learningView.session.endedAt !== null ? "已完成" : "学习中"}</h1>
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
        {multiActivity && (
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
                <>
                  <p className="muted">{activity.purpose}</p>
                  <div>
                    <TeachingSections blocks={activity.contentBlocks} />
                  </div>
                  <p className="muted" role="status">
                    ✓ 本活动已完成
                  </p>
                </>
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
              <div>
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
              </div>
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
      {learningView.session.endedAt !== null && !completionPending && <p role="status">本版本已完成并归档。<Link to={`/review/courses/${courseId}`}>去复习</Link></p>}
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

  const sortedBindings = activity.questionBindings.slice().sort((a, b) => a.order - b.order);

  /** 单 binding 渲染单元（锚点题与收尾题共用；design §5「BindingQuestion」）。 */
  const renderBindingQuestion = (
    binding: (typeof sortedBindings)[number],
    question: NonNullable<LearningViewDTO["questions"][number]>
  ) => {
    {
      const satisfied = satisfiedBindings.has(binding.bindingId);
      const feedback = outcome[binding.bindingId];
      return (
        <div key={binding.bindingId} className="teaching-checkpoint">
              <p>
                <strong>{question.prompt}</strong>
                {binding.required ? "" : <span className="muted">（可选）</span>}
              </p>
              {question.type === "single-choice" && (
                <div>
                  {question.choices!.map((choice) => (
                    <label key={choice.id}>
                      <input
                        type="radio"
                        name={binding.bindingId}
                        checked={localAnswers[binding.bindingId] === choice.id}
                        disabled={satisfied}
                        onChange={() => setLocalAnswers((prev) => ({ ...prev, [binding.bindingId]: choice.id }))}
                      />
                      {choice.text}
                    </label>
                  ))}
                </div>
              )}
              {question.type === "multiple-choice" && (
                <div>
                  {question.choices!.map((choice) => (
                    <label key={choice.id}>
                      <input
                        type="checkbox"
                        checked={((localAnswers[binding.bindingId] as string[]) ?? []).includes(choice.id)}
                        disabled={satisfied}
                        onChange={(event) =>
                          setLocalAnswers((prev) => {
                            const current = (prev[binding.bindingId] as string[]) ?? [];
                            return {
                              ...prev,
                              [binding.bindingId]: event.target.checked
                                ? [...current, choice.id]
                                : current.filter((id) => id !== choice.id)
                            };
                          })
                        }
                      />
                      {choice.text}
                    </label>
                  ))}
                </div>
              )}
              {question.type === "short-answer" && (
                <input
                  type="text"
                  value={(localAnswers[binding.bindingId] as string) ?? ""}
                  disabled={satisfied}
                  onChange={(event) => setLocalAnswers((prev) => ({ ...prev, [binding.bindingId]: event.target.value }))}
                />
              )}
              {question.type === "self-check" && (
                <ul>
                  {question.rubric!.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              )}
              {adaptive && question.type === "recall-prompt" && <textarea aria-label="回忆内容" maxLength={4000} value={(localAnswers[binding.bindingId] as string) ?? ""} onChange={event => setLocalAnswers(prev => ({ ...prev, [binding.bindingId]: event.target.value }))} />}
              {question.type === "recall-prompt" && (
                <ul>
                  {question.hints!.map((hint, index) => (
                    <li key={index}>{hint}</li>
                  ))}
                </ul>
              )}

              {!satisfied && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy !== null}
                  onClick={async () => {
                    if (busy !== null) return;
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
                  }}
                >
                  {question.type === "self-check" ? "自评完成" : question.type === "recall-prompt" ? "已回忆" : "提交答案"}
                </button>
              )}
              {feedback !== undefined && (
                <p role="status" className={feedback.result === "correct" ? "muted" : "error-panel"}>
                  {feedback.result === "correct" ? "✓ " : feedback.result === "incorrect" ? "✗ " : ""}
                  {feedback.feedback}
                  {feedback.judgedBy === "ai" && (
                    <>
                      {" · "}
                      <span className="muted">AI 判定</span>
                    </>
                  )}
                </p>
              )}
              {satisfied && <p className="muted">✓ 已答对</p>}
            </div>
      );
    }
  };

  const endBindings = sortedBindings.filter(binding => anchorBlockIdOf(binding.placement) === null && questions.some(question => question.id === binding.questionId));
  return (
    <div className={endBindings.length ? "activity-teaching-layout" : "activity-teaching-layout content-only"}>
      <div className="activity-teaching-main">
        {error && <p role="alert" className="error-panel">{error}</p>}
        <TeachingSections blocks={activity.contentBlocks} afterBlock={block => sortedBindings
          .filter(binding => anchorBlockIdOf(binding.placement) === block.blockId)
          .map(binding => {
            const question = questions.find(entry => entry.id === binding.questionId);
            return question === undefined ? null : renderBindingQuestion(binding, question);
          })} />
      </div>
      {endBindings.length > 0 && <aside className="activity-teaching-practice" aria-label="活动检查点">
        <h3>检查点</h3>
        <p className="muted">完成本活动要求的作答后继续。</p>
        {endBindings.map(binding => renderBindingQuestion(binding, questions.find(entry => entry.id === binding.questionId)!))}
      </aside>}
    </div>
  );
}
