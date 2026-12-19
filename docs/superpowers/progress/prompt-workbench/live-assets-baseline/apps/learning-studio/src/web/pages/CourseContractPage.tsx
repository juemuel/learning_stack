import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";
import type { ApprovedContractDTO, ContractDraftDTO } from "../../shared/syllabus-contracts.js";

type ContractView = ContractDraftDTO | ApprovedContractDTO;
type PageState =
  | { phase: "loading" }
  | { phase: "ready"; view: ContractView }
  | { phase: "busy"; view: ContractView; action: string }
  | { phase: "error"; view: ContractView; message: string };

function isApproved(view: ContractView): view is ApprovedContractDTO {
  return view.status === "approved";
}

function friendlyError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "AI_UNAVAILABLE") return "AI 服务暂时不可用，请稍后重试";
    if (error.code === "CONTRACT_DRAFT_STALE") return "课程设计已被修改，请刷新后重试";
    if (error.code === "CONTRACT_GATE_FAILED") return "生成的课程设计未通过质量检查，请重试或调整描述";
    if (error.code === "IDEMPOTENCY_KEY_REUSED") return "这个请求之前已经提交过，请调整后再试";
  }
  return error instanceof Error ? error.message : "操作失败";
}

/**
 * Contract 摘要确认页（spec 2026-09-21 §7.3）：只呈现可读摘要（不暴露原始
 * Contract JSON）；用户「接受课程设计」后生成正式大纲并进入审阅页；或用一句
 * 自然语言修改（重新推导 Contract Draft）。幂等 key 绑定（意图，重试复用）。
 */
export function CourseContractPage({ client: clientProp }: { client?: SyllabusClient }) {
  const [client] = useState<SyllabusClient>(() => clientProp ?? createSyllabusClient());
  const { courseId = "" } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<PageState>({ phase: "loading" });
  const [feedback, setFeedback] = useState("");
  // 幂等 key 绑定「意图」：同一动作（接受/某句修改/大纲生成）重试复用，换动作换新
  const keys = useRef({ approve: "", outline: "", revise: "", reviseText: "" });

  const reload = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const view = await client.getContract(courseId);
      setState({ phase: "ready", view });
    } catch (error) {
      setState({ phase: "error", view: { status: "draft", courseId, draftRevision: 0, seed: { seed: "", source: "user" }, contract: null as never, assumptions: [], evidence: [], unresolved: [], updatedAt: "" }, message: friendlyError(error) });
    }
  }, [client, courseId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const accept = async (view: ContractView) => {
    let approved: ApprovedContractDTO;
    if (isApproved(view)) {
      approved = view;
    } else {
      if (keys.current.approve === "") keys.current.approve = crypto.randomUUID();
      setState({ phase: "busy", view, action: "正在确认课程设计…" });
      approved = await client.approveContract(courseId, view.draftRevision, keys.current.approve);
    }
    if (keys.current.outline === "") keys.current.outline = crypto.randomUUID();
    setState({ phase: "busy", view: approved, action: "正在生成课程大纲…" });
    await client.generateOutlineFromContract(courseId, approved.contractRevisionId, keys.current.outline);
    navigate(`/author/syllabus/${courseId}`);
  };

  const revise = async (view: ContractDraftDTO) => {
    const text = feedback.trim();
    if (text === "") return;
    const reuse = keys.current.revise !== "" && keys.current.reviseText === text;
    if (!reuse) {
      keys.current.revise = crypto.randomUUID();
      keys.current.reviseText = text;
    }
    setState({ phase: "busy", view, action: "正在按你的反馈重新推导…" });
    const revised = await client.reviseContract(courseId, text, view.draftRevision, keys.current.revise);
    setFeedback("");
    setState({ phase: "ready", view: revised });
  };

  const run = async (fn: () => Promise<void>) => {
    // ready 与 error 态都可发起/重试动作（busy/loading 拦截）
    if (state.phase !== "ready" && state.phase !== "error") return;
    const view = state.view;
    try {
      await fn();
    } catch (error) {
      if (error instanceof ApiError && error.code === "CONTRACT_DRAFT_STALE") {
        await reload(); // 草稿已被并发修改 → 拉最新状态再让用户重试
        setState((current) => (current.phase === "loading" ? current : { phase: "error", view: current.view, message: friendlyError(error) }));
        return;
      }
      setState({ phase: "error", view, message: friendlyError(error) });
    }
  };

  if (state.phase === "loading") {
    return (
      <section className="course-contract">
        <p><Link className="button secondary" to="/author/courses">返回课程库</Link></p>
        <h1>课程设计</h1>
        <p className="muted">正在读取课程设计…</p>
      </section>
    );
  }

  const { view } = state;
  const busy = state.phase === "busy";
  const error = state.phase === "error" ? state.message : null;
  const contract = view.contract;
  const approvedView = isApproved(view);

  return (
    <section className="course-contract">
      <p><Link className="button secondary" to="/author/courses">返回课程库</Link></p>
      <h1>课程设计{approvedView ? "（已确认）" : ""}</h1>
      <p className="page-meta">
        {approvedView
          ? "课程设计已确认。生成课程大纲后进入审阅与激活。"
          : "AI 根据你的课程意图推导了教学设计。确认后生成大纲；也可以用一句话修改。"}
      </p>

      {error !== null && (
        <div className="error-panel" role="alert">
          <span>{error}</span>
        </div>
      )}
      {busy && <p className="muted">{state.phase === "busy" ? state.action : ""}</p>}

      {contract !== null && (
        <div className="contract-summary">
          <h2>能力目标</h2>
          <p>{contract.competencyGoal}</p>

          <h2>AI 推导的课程主线</h2>
          <ol>
            {contract.progression.map((stage) => (
              <li key={stage.stage}>
                <strong>{stage.stage}</strong>：{stage.purpose}
              </li>
            ))}
          </ol>

          <h2>默认学习边界</h2>
          <p>学习者起点：{contract.learnerLevel}</p>
          {contract.contentPolicy.excludedSections.length > 0 && (
            <p>明确不包含：{contract.contentPolicy.excludedSections.join("、")}</p>
          )}

          <h2>版本组织</h2>
          <p>
            每个{contract.learningUnit.label}围绕一项可验证能力（{contract.learningUnit.rationale}）。
          </p>

          <h2>掌握判定</h2>
          <p>{contract.masteryPolicy.promotionRule === "completion-does-not-imply-mastery" ? "完成教学后还需通过掌握检验，完成不等于掌握。" : contract.masteryPolicy.promotionRule}</p>

          {view.unresolved.filter((item) => item.severity !== "informational").length > 0 && (
            <>
              <h2>待核验</h2>
              <ul>
                {view.unresolved
                  .filter((item) => item.severity !== "informational")
                  .map((item) => (
                    <li key={item.key}>{item.reason}</li>
                  ))}
              </ul>
            </>
          )}

          {view.assumptions.length > 0 && (
            <>
              <h2>AI 做出的假设（可修正）</h2>
              <ul>
                {view.assumptions.map((assumption) => (
                  <li key={assumption.key}>
                    {assumption.value}（置信度：{assumption.confidence === "high" ? "高" : assumption.confidence === "medium" ? "中" : "低"}）
                  </li>
                ))}
              </ul>
            </>
          )}

          {!approvedView && <p className="muted">当前为草稿修订 {view.draftRevision}，确认后生效。</p>}
          {approvedView && <p className="muted">已确认的课程设计修订 {view.revisionNumber}。</p>}
        </div>
      )}

      <div className="contract-actions">
        {approvedView ? (
          <button type="button" className="button" disabled={busy} onClick={() => void run(() => accept(view))}>
            生成课程大纲
          </button>
        ) : (
          <>
            <button type="button" className="button" disabled={busy} onClick={() => void run(() => accept(view))}>
              接受课程设计
            </button>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(() => revise(view));
              }}
            >
              <label>
                用自然语言修改
                <textarea
                  value={feedback}
                  onChange={(event) => setFeedback(event.target.value)}
                  rows={2}
                  placeholder="例如：把固定收益提前；增加伦理案例；不要默认我已掌握 Level I。"
                  disabled={busy}
                />
              </label>
              <button type="submit" className="button secondary" disabled={busy || feedback.trim() === ""}>
                提交修改
              </button>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
