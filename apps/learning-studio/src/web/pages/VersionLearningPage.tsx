import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createLearningClient, type LearningClient, type LearningViewDTO } from "../api/learning-client.js";
import type { ContentBlock } from "../../shared/version-contracts.js";

type Phase =
  | { kind: "booting" }
  | { kind: "generating"; jobId: string }
  | { kind: "error"; message: string; stage: "generate" | "session"; jobId?: string }
  | { kind: "learning" }
  | { kind: "done"; nextBlueprintId: string | null };

/** 会话/生成幂等键按 (courseId, blueprintId) 绑定浏览器会话：刷新恢复同一会话/同一生成流。 */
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
      return block.level === 1 ? <h3>{block.text}</h3> : <h4>{block.text}</h4>;
    case "prose":
      return (
        <>
          {block.paragraphs.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </>
      );
    case "list":
      return block.ordered ? (
        <ol>
          {block.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ol>
      ) : (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      );
    case "callout":
      return (
        <p className="muted" role="note">
          {block.text}
        </p>
      );
    case "quote":
      return (
        <blockquote>
          {block.text}
          {block.source !== undefined && <span className="muted"> —— {block.source}</span>}
        </blockquote>
      );
    case "code":
      return (
        <pre>
          <code>{block.code}</code>
        </pre>
      );
    case "formula":
      return <p>
        <code>{block.latex}</code>
      </p>;
    case "image":
      return <img src={block.assetRef} alt={block.alt} />;
    case "summary":
      return (
        <ul>
          {block.points.map((point, index) => (
            <li key={index}>{point}</li>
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
            <p key={index}>{paragraph}</p>
          ))}
        </section>
      );
    default:
      return null;
  }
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
  activities: LearningViewDTO["activities"];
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
  const [client] = useState<LearningClient>(() => clientProp ?? createLearningClient());
  const [phase, setPhase] = useState<Phase>({ kind: "booting" });
  const [view, setView] = useState<LearningViewDTO | null>(null);
  /** 已完成活动的回看展开集合（design 2026-09-23 验收裁定：默认折叠，轨道/标题可展开）。 */
  const [expandedCompleted, setExpandedCompleted] = useState<ReadonlySet<string>>(new Set());
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const createSession = useCallback(async (): Promise<LearningViewDTO> => {
    const sessionKey = persistedKey("sb-learn-key", courseId, blueprintId);
    const result = await client.createSession(courseId, blueprintId, sessionKey);
    return client.getLearningView(result.session.sessionId);
  }, [client, courseId, blueprintId]);

  const pollJob = useCallback(
    (jobId: string, onSucceeded: () => void, onError: (message: string) => void, attempt = 0) => {
      if (attempt > 300) {
        onError("生成超时，请稍后重试");
        return;
      }
      pollTimer.current = setTimeout(async () => {
        try {
          const job = await client.getJob(courseId, jobId);
          if (job.status === "succeeded") {
            onSucceeded();
          } else if (job.status === "failed") {
            onError(generationFailureMessage(job));
          } else if (job.status === "recovery-required") {
            onError("生成结果无法安全恢复，已保留证据等待管理员处理");
          } else {
            pollJob(jobId, onSucceeded, onError, attempt + 1);
          }
        } catch (cause) {
          onError(cause instanceof Error ? cause.message : "生成状态查询失败");
        }
      }, 300);
    },
    [client, courseId]
  );

  useEffect(() => {
    let stale = false;
    const boot = async (): Promise<void> => {
      try {
        // 主线顺序解锁预检：存在更早未完成版本时，不触发昂贵的真实生成，
        // 直接给出可读引导（服务端在建会话层同样强制此规则）。
        try {
          const statuses = await client.versionStatuses(courseId);
          const index = statuses.versions.findIndex((v) => v.blueprintId === blueprintId);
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
          // 状态查询失败不阻塞主流程（继续走原逻辑，服务端仍是权威校验）
        }
        const view = await createSession();
        if (!stale) {
          setView(view);
          setPhase({ kind: "learning" });
        }
      } catch (error) {
        if (stale) return;
        if (error instanceof ApiError && error.status === 404) {
          // 快照未生成 → 触发生成（幂等键绑定浏览器会话；重试换新键）
          const genKey = persistedKey("sb-gen-key", courseId, blueprintId);
          try {
            const start = await client.startGeneration(courseId, blueprintId, genKey);
            if (start.status === "succeeded" && typeof start.snapshotId === "string") {
              const view = await createSession();
              if (!stale) {
                setView(view);
                setPhase({ kind: "learning" });
              }
              return;
            }
            if (typeof start.jobId === "string") {
              if (!stale) setPhase({ kind: "generating", jobId: start.jobId });
              pollJob(
                start.jobId,
                async () => {
                  const view = await createSession();
                  if (!stale) {
                    setView(view);
                    setPhase({ kind: "learning" });
                  }
                },
                (message) => {
                  if (!stale) setPhase({ kind: "error", message, stage: "generate", jobId: start.jobId });
                }
              );
              return;
            }
            if (!stale) setPhase({ kind: "error", message: "生成启动失败，请重试", stage: "generate" });
            return;
          } catch (startError) {
            if (!stale) {
              setPhase({
                kind: "error",
                message: startError instanceof Error ? startError.message : "生成启动失败，请重试",
                stage: "generate"
              });
            }
            return;
          }
        }
        if (!stale) {
          setPhase({ kind: "error", message: error instanceof Error ? error.message : "加载失败", stage: "session" });
        }
      }
    };
    void boot();
    return () => {
      stale = true;
      if (pollTimer.current !== null) clearTimeout(pollTimer.current);
    };
  }, [courseId, blueprintId, client, createSession, pollJob]);

  const retryGeneration = async () => {
    setPhase({ kind: "error", message: "正在重试…", stage: "generate" });
    const freshKey = crypto.randomUUID();
    try {
      // 已有 Job（含失败）→ 专用 retry 端点；否则会 409 GENERATION_IN_PROGRESS
      if (phase.kind === "error" && phase.stage === "generate" && typeof phase.jobId === "string") {
        const job = await client.retryGeneration(courseId, phase.jobId, freshKey);
        setPhase({ kind: "generating", jobId: job.jobId });
        pollJob(
          job.jobId,
          async () => {
            const view = await createSession();
            setView(view);
            setPhase({ kind: "learning" });
          },
          (message) => setPhase({ kind: "error", message, stage: "generate", jobId: job.jobId })
        );
        return;
      }
      const start = await client.startGeneration(courseId, blueprintId, freshKey);
      if (start.status === "succeeded") {
        const view = await createSession();
        setView(view);
        setPhase({ kind: "learning" });
        return;
      }
      if (typeof start.jobId === "string") {
        setPhase({ kind: "generating", jobId: start.jobId });
        pollJob(
          start.jobId,
          async () => {
            const view = await createSession();
            setView(view);
            setPhase({ kind: "learning" });
          },
          (message) => setPhase({ kind: "error", message, stage: "generate" })
        );
        return;
      }
      // 已有快照（此前其实已生成成功）→ 直接进入
      const view = await createSession();
      setView(view);
      setPhase({ kind: "learning" });
    } catch (cause) {
      setPhase({ kind: "error", message: cause instanceof Error ? cause.message : "重试失败", stage: "generate" });
    }
  };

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

  if (phase.kind === "generating") {
    return (
      <section className="version-learning">
      <Link to={`/learn/courses/${courseId}`} className="back-link">
        ← 返回课程总览
      </Link>
        <h1>正在生成 {blueprintId}…</h1>
        <p className="muted" role="status">
          AI 正在为这一版本生成全部学习内容，通常需要几十秒。生成完成后将自动进入学习。
        </p>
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
          {phase.stage === "generate" ? (
            <button type="button" className="button secondary" onClick={() => void retryGeneration()}>
              重试生成
            </button>
          ) : (
            <button type="button" className="button secondary" onClick={() => window.location.reload()}>
              重试
            </button>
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

  const allCompleted = currentActivity === null;

  const multiActivity = learningView.activities.length > 1;

  return (
    <section className="version-learning">
      <Link to={`/learn/courses/${courseId}`} className="back-link">
        ← 返回课程总览
      </Link>
      <h1>{blueprintId} · 学习中</h1>
      {multiActivity && (
        <p className="page-meta">
          进度：{completedCount}/{learningView.activities.length} 个活动已完成
        </p>
      )}
      <div className="version-learning-body">
        {multiActivity && (
          <ActivityRail
            activities={learningView.activities}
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
                    {activity.contentBlocks.map((block) => (
                      <ContentBlockView key={block.blockId} block={block} />
                    ))}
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
                  onRefresh={async () => {
                    setView(await client.getLearningView(learningView.session.sessionId));
                  }}
                />
                {activity.completionRule.type === "content-read" && (
                  <button
                    type="button"
                    className="button"
                    onClick={async () => {
                      await client.completeActivity(learningView.session.sessionId, activity.id);
                      setView(await client.getLearningView(learningView.session.sessionId));
                    }}
                  >
                    我已读完，继续
                  </button>
                )}
                {activity.completionRule.type === "review-checkpoint" && (
                  <button
                    type="button"
                    className="button"
                    onClick={async () => {
                      await client.completeActivity(learningView.session.sessionId, activity.id);
                      setView(await client.getLearningView(learningView.session.sessionId));
                    }}
                  >
                    完成检查点
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {allCompleted && (
        <div>
          <h2>本版本全部活动已达成</h2>
          <button type="button" className="button" onClick={async () => {
            const result = await client.completeVersion(learningView.session.sessionId);
            setPhase({ kind: "done", nextBlueprintId: result.nextBlueprintId });
          }}>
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
  onRefresh
}: {
  activity: LearningViewDTO["activities"][number];
  questions: LearningViewDTO["questions"];
  attempts: LearningViewDTO["session"]["attempts"];
  client: LearningClient;
  sessionId: string;
  onRefresh: () => Promise<void>;
}) {
  const [localAnswers, setLocalAnswers] = useState<Record<string, unknown>>({});
  const [outcome, setOutcome] = useState<Record<string, { result: string; feedback: string; judgedBy?: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  // 已有正确记录的 binding：显示达成状态
  const satisfiedBindings = new Set(
    attempts.filter((attempt) => attempt.result === "correct").map((attempt) => attempt.bindingId)
  );

  const submit = async (bindingId: string): Promise<void> => {
    setBusy(bindingId);
    try {
      const outcome = await client.submitAttempt(sessionId, bindingId, localAnswers[bindingId]);
      setOutcome((prev) => ({ ...prev, [bindingId]: { result: outcome.result, feedback: outcome.feedback, judgedBy: outcome.judgedBy } }));
      if (outcome.activityCompleted) await onRefresh();
    } finally {
      setBusy(null);
    }
  };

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
        <div key={binding.bindingId}>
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
                  disabled={busy === binding.bindingId}
                  onClick={async () => {
                    setBusy(binding.bindingId);
                    try {
                      const answer =
                        question.type === "self-check"
                          ? { selfAssessment: "done" }
                          : question.type === "recall-prompt"
                            ? { recalled: true }
                            : localAnswers[binding.bindingId];
                      const outcome = await client.submitAttempt(sessionId, binding.bindingId, answer);
                      setOutcome((prev) => ({
                        ...prev,
                        [binding.bindingId]: { result: outcome.result, feedback: outcome.feedback, judgedBy: outcome.judgedBy }
                      }));
                      if (outcome.activityCompleted) await onRefresh();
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

  return (
    <div>
      {activity.contentBlocks.map((block) => (
        <Fragment key={block.blockId}>
          <ContentBlockView block={block} />
          {sortedBindings
            .filter((binding) => anchorBlockIdOf(binding.placement) === block.blockId)
            .map((binding) => {
              const question = questions.find((entry) => entry.id === binding.questionId);
              return question === undefined ? null : renderBindingQuestion(binding, question);
            })}
        </Fragment>
      ))}
      {sortedBindings
        .filter((binding) => anchorBlockIdOf(binding.placement) === null)
        .map((binding) => {
          const question = questions.find((entry) => entry.id === binding.questionId);
          return question === undefined ? null : renderBindingQuestion(binding, question);
        })}
    </div>
  );
}
