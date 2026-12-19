import { runtimeModeOf, type RuntimeMode } from "../../shared/adaptive-contracts.js";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createSyllabusClient } from "../api/syllabus-client.js";
import { createLearningClient, type VersionStatus } from "../api/learning-client.js";
import { createReviewClient, type ReviewMasteryVersion, type ReviewSummary } from "../api/review-client.js";
import type { SyllabusCourseOverviewDTO, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN");
}

/** 操作错误 → 「文案 + 是否需重载」；并发/过期类一律自动刷新到最新状态（spec §14.3）。 */
function actionMessage(error: unknown): { message: string; reload: boolean } {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "SYLLABUS_CHANGED":
        return { message: "大纲已在其他窗口变更，已刷新为最新状态", reload: true };
      case "DRAFT_STALE":
        return { message: "草稿已在其他窗口更新，已刷新为最新状态", reload: true };
      case "DRAFT_NOT_FOUND":
        return { message: "没有待处理的草稿（可能已被激活），已刷新为最新状态", reload: true };
      case "SYLLABUS_LOCKED":
        return { message: "该大纲已生成版本快照并进入锁定，无法再修改", reload: true };
      case "IDEMPOTENCY_KEY_REUSED":
        return { message: "该操作已提交过，已刷新为最新状态", reload: true };
      case "AI_UNAVAILABLE":
        // 用户侧文案不带配置细节；配置详情留在服务端日志/内部诊断
        return { message: "AI 服务暂时不可用，请稍后重试", reload: false };
      case "COURSE_NOT_FOUND":
        return { message: "课程不存在或已被删除", reload: false };
      default:
        return { message: error.message, reload: false };
    }
  }
  return { message: error instanceof Error ? error.message : "操作失败", reload: false };
}

/** 单版本入口（S-B 解锁 + S-D 复习）：无快照 → 开始；已生成未完成 → 继续；已完成 → 复习入口（有到期/错题时可点，附掌握摘要）。 */
function StartControl({
  courseId,
  blueprintId,
  status,
  mastery,
  reviewOpen
}: {
  courseId: string;
  blueprintId: string;
  status: VersionStatus | undefined;
  mastery: ReviewMasteryVersion | undefined;
  reviewOpen: boolean;
}) {
  if (status === undefined) {
    return (
      <button type="button" className="button" disabled>
        加载中…
      </button>
    );
  }
  if (status.completed) {
    return (
      <span>
        <Link className="button" to={`/learn/courses/${courseId}/versions/${blueprintId}/details`}>已完成 · 查看详情</Link>{" "}
        {reviewOpen && (
          <Link className="button" to={`/review/courses/${courseId}`}>
            已完成 · 去复习
          </Link>
        )}
        {mastery !== undefined && (
          <span className="muted">
            {" "}
            掌握 {mastery.mastered}/{mastery.total} · 待复习 {mastery.needsReview}
          </span>
        )}
      </span>
    );
  }
  return (
    <span>
    <Link className="button" to={`/learn/courses/${courseId}/versions/${blueprintId}`}>
      {status.hasSnapshot || status.ready ? "继续" : status.runtimeMode === "adaptive-activity" ? "查看进度 / 继续" : "开始"} {blueprintId}
    </Link>
    {status.runtimeMode === "adaptive-activity" && <span className="muted"> {status.generationStatus === "failed" ? "生成失败，可进入重试" : status.generationStatus === "recovery-required" ? "需要恢复" : status.ready ? `已就绪 ${status.readyCount ?? 0}/${status.plannedCount ?? 0} 步` : status.generationStatus === "not-started" ? "尚未开始，可进入继续" : "规划与首步骤正在准备"}</span>}
    </span>
  );
}

/**
 * 学习路线蓝图卡（spec §5.2）。showStart 时按版本状态渲染入口（S-B 解锁）：
 * 无快照 → 开始（学习页触发生成）；已生成未完成 → 继续；已完成 → 禁用「已完成」。
 */
function BlueprintList({
  blueprints,
  showStart,
  courseId,
  statuses,
  mastery,
  reviewOpen
}: {
  blueprints: VersionBlueprint[];
  showStart: boolean;
  courseId: string;
  statuses: VersionStatus[] | null;
  mastery: Map<string, ReviewMasteryVersion> | null;
  reviewOpen: boolean;
}) {
  if (blueprints.length === 0) return <p className="muted">学习路线尚未生成。</p>;
  return (
    <ol>
      {blueprints.map((bp) => (
        <li key={bp.id}>
          <h3>
            {bp.title} <span className="muted">{bp.id}</span>
          </h3>
          <p>{bp.introduction}</p>
          <dl>
            <dt>学习目标</dt>
            <dd>{bp.learningGoal}</dd>
            <dt>内容范围</dt>
            <dd>{bp.scope}</dd>
            <dt>预计学习时间</dt>
            <dd>{bp.estimatedStudyTime}</dd>
            <dt>专业边界</dt>
            <dd>{bp.boundaries.professional.join("；") || "—"}</dd>
            <dt>安全边界</dt>
            <dd>{bp.boundaries.safety.join("；") || "—"}</dd>
            <dt>版权边界</dt>
            <dd>{bp.boundaries.copyright.join("；") || "—"}</dd>
          </dl>
          {showStart && (
            <p>
              <StartControl
                courseId={courseId}
                blueprintId={bp.id}
                status={statuses?.find((entry) => entry.blueprintId === bp.id)}
                mastery={mastery?.get(bp.id) ?? undefined}
                reviewOpen={reviewOpen}
              />
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function NormsList({ norms }: { norms: TeachingNorms }) {
  const METRIC_LABELS: Record<string, string> = {
    "vocabulary-entry-count": "新词汇",
    "grammar-pattern-count": "语法点",
    "content-block-count": "内容块",
    "question-count": "题目"
  };
  return (
    <dl>
      <dt>语言风格</dt>
      <dd>{norms.languageStyle}</dd>
      <dt>单次交互承载</dt>
      <dd>
        {norms.learningDesign.contentPolicy.loadRules.length === 0
          ? "—"
          : norms.learningDesign.contentPolicy.loadRules
              .map((rule) =>
                rule.maximum === null
                  ? `${METRIC_LABELS[rule.metric] ?? rule.metric}：不限`
                  : `${METRIC_LABELS[rule.metric] ?? rule.metric} ≤ ${rule.maximum} ${rule.unit}`
              )
              .join(" / ")}
      </dd>
      <dt>互动规则</dt>
      <dd>{norms.interactionRules.join("；") || "—"}</dd>
      <dt>必备内容板块</dt>
      <dd>{norms.requiredContentSections.join("；") || "—"}</dd>
    </dl>
  );
}

/**
 * 制作端「课程大纲页」（spec §16）：草稿审阅与已激活路线页共用一条路由（S-12 完整形态）。
 * 幂等 key 各绑定「意图签名」（微调：courseId/期望修订/反馈；激活：期望令牌/草稿修订），
 * 用 ref 保存：错误重试走错误发生时存下的闭包，读 state 会拿到旧值（stale closure）。
 */
export function SyllabusCoursePage() {
  const { courseId = "" } = useParams();
  const [client] = useState(() => createSyllabusClient());
  const [learningClient] = useState(() => createLearningClient());
  const [reviewClient] = useState(() => createReviewClient());
  const [versionStatuses, setVersionStatuses] = useState<VersionStatus[] | null>(null);
  const [mastery, setMastery] = useState<Map<string, ReviewMasteryVersion> | null>(null);
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary | null>(null);
  const [overview, setOverview] = useState<SyllabusCourseOverviewDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionRetry, setActionRetry] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState<"tune" | "activate" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>("version-snapshot");
  const [forkOpen, setForkOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const tuneAttemptRef = useRef<{ sig: string; key: string } | null>(null);
  const activateAttemptRef = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    client
      .getOverview(courseId)
      .then((data) => {
        if (!stale) setOverview(data);
      })
      .catch((error) => {
        if (!stale) setLoadError(actionMessage(error).message);
      });
    return () => {
      stale = true;
    };
  }, [courseId, reloadKey]);

  // 已激活大纲：拉取逐版本状态（开始/继续/已完成解锁，spec §6.1 触发点唯一）；
  // 存在已完成版本时并行拉取复习摘要与掌握分布（S-D：已完成行替换禁用提示为复习入口）
  useEffect(() => {
    if (overview === null || overview.current === null) return;
    let stale = false;
    learningClient
      .versionStatuses(courseId)
      .then((data) => {
        if (!stale) setVersionStatuses(data.versions);
      })
      .catch(() => {
        if (!stale) setVersionStatuses([]);
      });
    reviewClient
      .mastery(courseId)
      .then((data) => {
        if (!stale) setMastery(new Map(data.versions.map((version) => [version.blueprintId, version])));
      })
      .catch(() => {
        if (!stale) setMastery(new Map());
      });
    reviewClient
      .summary(courseId)
      .then((data) => {
        if (!stale) setReviewSummary(data);
      })
      .catch(() => {
        if (!stale) setReviewSummary(null);
      });
    return () => {
      stale = true;
    };
  }, [overview, courseId, learningClient, reviewClient, reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  const submitTune = async (expectedDraftRevision: number) => {
    const trimmed = feedback.trim();
    if (trimmed === "" || busy !== null) return;
    const sig = `${courseId}|${expectedDraftRevision}|${trimmed}`;
    const key = tuneAttemptRef.current?.sig === sig ? tuneAttemptRef.current.key : crypto.randomUUID();
    if (tuneAttemptRef.current?.sig !== sig) tuneAttemptRef.current = { sig, key };
    setBusy("tune");
    setActionError(null);
    setActionRetry(null);
    try {
      setOverview(await client.fineTune(courseId, trimmed, expectedDraftRevision, key));
      setFeedback("");
    } catch (error) {
      const { message, reload: shouldReload } = actionMessage(error);
      setActionError(message);
      setActionRetry(() => () => void submitTune(expectedDraftRevision));
      if (shouldReload) reload();
    } finally {
      setBusy(null);
    }
  };

  const submitActivate = async () => {
    if (overview === null || overview.draft === null || busy !== null) return;
    const sig = `${overview.expectedCurrentSyllabusRevisionId ?? ""}|${overview.draft.draftRevision}|${runtimeMode}`;
    const key = activateAttemptRef.current?.sig === sig ? activateAttemptRef.current.key : crypto.randomUUID();
    if (activateAttemptRef.current?.sig !== sig) activateAttemptRef.current = { sig, key };
    setBusy("activate");
    setActionError(null);
    setActionRetry(null);
    try {
      const result = await client.activate(
        courseId,
        { expectedCurrentSyllabusRevisionId: overview.expectedCurrentSyllabusRevisionId, expectedDraftRevision: overview.draft.draftRevision, runtimeMode },
        key
      );
      setOverview(result.overview);
      setFeedback("");
    } catch (error) {
      const { message, reload: shouldReload } = actionMessage(error);
      setActionError(message);
      setActionRetry(() => () => void submitActivate());
      if (shouldReload) reload();
    } finally {
      setBusy(null);
    }
  };

  if (overview === null && loadError === null) {
    return (
      <section className="syllabus-course">
        <p><Link className="button secondary" to="/author/courses">返回课程库</Link></p>
        <p className="muted" role="status">加载中…</p>
      </section>
    );
  }
  if (loadError !== null) {
    return (
      <section className="syllabus-course">
        <p><Link className="button secondary" to="/author/courses">返回课程库</Link></p>
        <div className="error-panel" role="alert">
          <span>{loadError}</span>
          <button type="button" className="button secondary" onClick={reload}>
            重试
          </button>
        </div>
      </section>
    );
  }
  if (overview === null) return null;

  const { draft, current, locked } = overview;
  const status = locked ? "已锁定" : draft !== null ? "待审阅草稿" : current !== null ? "已激活" : "无大纲";
  const nextRevision = current !== null ? current.revisionNumber + 1 : 1;

  return (
    <section className="syllabus-course">
      <p><Link className="button secondary" to="/author/courses">返回课程库</Link></p>
      <h1>{overview.title}</h1>
      <p className="page-meta">
        课程 ID：{overview.courseId} · 状态：{status}
      </p>

      {actionError !== null && (
        <div className="error-panel" role="alert">
          <span>{actionError}</span>
          {actionRetry !== null && (
            <button type="button" className="button secondary" disabled={busy !== null} onClick={actionRetry}>
              重试
            </button>
          )}
        </div>
      )}

      {locked && (
        <p role="status" className="muted">
          该课程大纲已锁定；后续按已冻结的学习模式推进内容。
        </p>
      )}

      {!locked && draft !== null ? (
        <div>
          <h2>大纲草稿 · 审阅</h2>
          {current !== null && <p className="muted">基于已激活大纲的工作副本；激活后发布为修订 #{nextRevision}。</p>}
          {draft.userBrief !== undefined && draft.userBrief !== "" && <p className="muted">你的目标：{draft.userBrief}</p>}
          <p>{draft.description}</p>

          <h3>课程规范</h3>
          <NormsList norms={draft.teachingNorms} />

          <h3>学习路线（大纲确认后进入版本生成）</h3>
          <BlueprintList blueprints={draft.versionBlueprints} showStart={false} courseId={courseId} statuses={null} mastery={null} reviewOpen={false} />

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitTune(draft.draftRevision);
            }}
          >
            <label>
              微调反馈（告诉 AI 这一版要改什么）
              <textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} rows={3} />
            </label>
            <p>
              <button type="submit" className="button secondary" disabled={busy !== null || feedback.trim() === ""}>
                {busy === "tune" ? "微调中…" : "保存微调"}
              </button>
            </p>
          </form>

          <fieldset disabled={busy !== null}>
            <legend>学习模式（激活后冻结）</legend>
            <label><input type="radio" name="runtimeMode" value="version-snapshot" checked={runtimeMode === "version-snapshot"} onChange={() => { setRuntimeMode("version-snapshot"); setActionRetry(null); }} />整版学习</label>
            <label><input type="radio" name="runtimeMode" value="adaptive-activity" checked={runtimeMode === "adaptive-activity"} onChange={() => { setRuntimeMode("adaptive-activity"); setActionRetry(null); }} />逐 Activity 学习</label>
          </fieldset>
          <p>
            <button type="button" className="button" disabled={busy !== null} onClick={() => void submitActivate()}>
              {busy === "activate" ? "激活中…" : "激活大纲"}
            </button>
          </p>
          <p className="muted">激活后成为课程的修订 #{nextRevision}，并向学习端发布这份大纲与学习路线。</p>
        </div>
      ) : current !== null ? (
        <div>
          <h2>课程大纲（已激活）</h2>
          <p>学习模式：{(current.runtimeMode ?? runtimeModeOf(current.content)) === "adaptive-activity" ? "逐 Activity 学习" : "整版学习"}（已冻结）</p>
          <p className="page-meta">
            修订 #{current.revisionNumber} · 激活于 {formatTime(current.activatedAt)}
          </p>
          {current.baseSyllabusRevisionId !== null && <p className="muted">由 {current.baseSyllabusRevisionId} 微调而来</p>}
          <p>{current.content.description}</p>

          <h3>课程规范</h3>
          <NormsList norms={current.content.teachingNorms} />

          <h3>学习路线</h3>
          <BlueprintList
            blueprints={current.content.versionBlueprints}
            showStart
            courseId={courseId}
            statuses={versionStatuses}
            mastery={mastery}
            reviewOpen={reviewSummary !== null && (reviewSummary.due > 0 || reviewSummary.wrongAnswerOpen > 0)}
          />

          {!locked && (
            <div>
              <p className="muted">尚未生成任何版本快照——仍可对这份已激活大纲微调并重新激活，升级为新修订。</p>
              {!forkOpen ? (
                <p>
                  <button type="button" className="button secondary" onClick={() => setForkOpen(true)}>
                    微调当前大纲
                  </button>
                </p>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitTune(0);
                  }}
                >
                  <label>
                    微调反馈（从当前激活大纲派生新的工作副本）
                    <textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} rows={3} />
                  </label>
                  <p>
                    <button type="submit" className="button secondary" disabled={busy !== null || feedback.trim() === ""}>
                      {busy === "tune" ? "微调中…" : "保存微调"}
                    </button>
                    <button type="button" className="button secondary" disabled={busy !== null} onClick={() => setForkOpen(false)}>
                      取消
                    </button>
                  </p>
                </form>
              )}
            </div>
          )}
        </div>
      ) : (
        <div>
          <p className="muted">没有可审阅或已激活的大纲。</p>
          <p>
            <Link className="button" to="/author/syllabus/new">
              用 AI 创建课程
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
