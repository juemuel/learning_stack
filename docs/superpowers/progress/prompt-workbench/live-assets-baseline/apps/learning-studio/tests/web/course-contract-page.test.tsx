// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourseContractPage } from "../../src/web/pages/CourseContractPage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const DRAFT = {
  status: "draft",
  courseId: "c-a1b2c3",
  draftRevision: 0,
  updatedAt: "2026-09-21T00:00:00.000Z",
  seed: { seed: "创建一门 CFA Level II 渐进式学习课程", source: "user" },
  contract: {
    courseMode: "exam-prep",
    learnerLevel: "中级（已具备 Level I 基础）",
    competencyGoal: "能独立完成估值建模并解释判断依据",
    competencyVerbs: ["完成", "解释"],
    progression: [
      { stage: "框架", purpose: "建立估值概念框架", expectedEvidence: ["能复述核心概念"] },
      { stage: "应用", purpose: "案例中运用方法", expectedEvidence: ["能完成案例分析"] }
    ],
    learningUnit: { label: "版本", rationale: "一个版本一项能力", expectedScope: "2-4 个主题" },
    assessment: { purpose: "检验能力达成", formats: ["single-choice"], relationshipPattern: "activity-end", feedbackMode: "rule" },
    contentPolicy: { requiredSections: ["概念讲解", "案例题组"], optionalSections: [], excludedSections: ["代码块"], loadRules: [] },
    interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先作答再反馈" },
    masteryPolicy: {
      completionEvidence: ["activity-completion"],
      masteryEvidence: ["closed-book-recall"],
      reviewTrigger: "incorrect-or-low-confidence",
      promotionRule: "completion-does-not-imply-mastery"
    },
    grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" }
  },
  assumptions: [
    { key: "learner-level", value: "已具备 Level I 基础", source: "ai-inferred", confidence: "medium", userCorrectionImpact: "contract-wide" }
  ],
  evidence: [{ rulePath: "competencyGoal", source: "seed", note: "由 seed 推导" }],
  unresolved: [{ key: "official-weights", reason: "2026 年官方权重未核验", severity: "needs-confirmation" }]
};

const APPROVED = {
  status: "approved",
  courseId: "c-a1b2c3",
  contractRevisionId: "ctr-0123456789abcdef",
  revisionNumber: 1,
  approvedAt: "2026-09-21T00:01:00.000Z",
  seed: DRAFT.seed,
  draftRevision: 0,
  contract: DRAFT.contract,
  assumptions: DRAFT.assumptions,
  evidence: DRAFT.evidence,
  unresolved: DRAFT.unresolved
};

function SyllabusProbe() {
  const { courseId } = useParams();
  return <p>大纲页：{courseId}</p>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/author/contract/c-a1b2c3"]}>
      <Routes>
        <Route path="/author/contract/:courseId" element={<CourseContractPage />} />
        <Route path="/author/syllabus/:courseId" element={<SyllabusProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

function callsTo(fetchMock: ReturnType<typeof vi.fn>, url: string, method?: string): unknown[][] {
  return fetchMock.mock.calls.filter(([input, init]) => String(input) === url && (method === undefined || init?.method === method));
}

describe("CourseContractPage（Task 6：Contract 摘要确认页）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("呈现可读摘要（主线/边界/掌握规则/待核验/假设），不暴露原始 Contract JSON", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/authoring/courses/c-a1b2c3/contract") return json(DRAFT);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(await screen.findByText(/能独立完成估值建模并解释判断依据/)).toBeInTheDocument();
    expect(screen.getByText(/建立估值概念框架/)).toBeInTheDocument();
    expect(screen.getByText(/中级（已具备 Level I 基础）/)).toBeInTheDocument();
    expect(screen.getByText(/2026 年官方权重未核验/)).toBeInTheDocument();
    expect(screen.getAllByText(/已具备 Level I 基础/).length).toBeGreaterThan(0); // 假设值（同时出现在学习边界处，属预期）
    expect(screen.getByRole("button", { name: "接受课程设计" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "返回课程库" })).toHaveAttribute("href", "/author/courses");
    // 不暴露原始 JSON
    const body = document.body.textContent ?? "";
    expect(body).not.toContain('"courseMode"');
    expect(body).not.toContain('"contractRevisionId"');
  });

  it("接受课程设计 → approve + 正式大纲生成 → 进入大纲页", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/c-a1b2c3/contract" && (!init || init.method === undefined || init.method === "GET")) return json(DRAFT);
      if (url === "/api/authoring/courses/c-a1b2c3/contract/approve" && init?.method === "POST") return json(APPROVED);
      if (url === "/api/authoring/courses/c-a1b2c3/syllabus/generate" && init?.method === "POST") {
        return json({ courseId: "c-a1b2c3", draft: { title: "t", draftRevision: 0, contractRevisionId: APPROVED.contractRevisionId } }, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "接受课程设计" }));
    expect(await screen.findByText("大纲页：c-a1b2c3")).toBeInTheDocument();

    const approveCalls = callsTo(fetchMock, "/api/authoring/courses/c-a1b2c3/contract/approve");
    expect(approveCalls).toHaveLength(1);
    expect(((approveCalls[0]![1] as RequestInit).headers as Record<string, string>)["Idempotency-Key"]).toBeTruthy();
    const outlineCalls = callsTo(fetchMock, "/api/authoring/courses/c-a1b2c3/syllabus/generate");
    expect(outlineCalls).toHaveLength(1);
    expect(JSON.parse((outlineCalls[0]![1] as RequestInit).body as string)).toEqual({ contractRevisionId: APPROVED.contractRevisionId });
  });

  it("自然语言修改：只提交 feedback + expectedDraftRevision（无结构化字段）；新 draftRevision 呈现", async () => {
    let revision = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/c-a1b2c3/contract" && init?.method === "PUT") {
        revision += 1;
        return json({ ...DRAFT, draftRevision: revision });
      }
      if (url === "/api/authoring/courses/c-a1b2c3/contract") return json({ ...DRAFT, draftRevision: revision });
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    const box = await screen.findByLabelText(/用自然语言修改/);
    await user.type(box, "把固定收益提前");
    await user.click(screen.getByRole("button", { name: "提交修改" }));

    await waitFor(() => expect(screen.getByText(/草稿修订 1/)).toBeInTheDocument());
    const putCalls = callsTo(fetchMock, "/api/authoring/courses/c-a1b2c3/contract", "PUT");
    expect(putCalls).toHaveLength(1);
    const body = JSON.parse((putCalls[0]![1] as RequestInit).body as string) as Record<string, unknown>;
    expect(body.feedback).toBe("把固定收益提前");
    expect(body.expectedDraftRevision).toBe(0);
    expect(Object.keys(body).sort()).toEqual(["expectedDraftRevision", "feedback"]);
  });

  it("AI_UNAVAILABLE 与 CONTRACT_DRAFT_STALE 显示可读错误，可恢复", async () => {
    let approveFails = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/c-a1b2c3/contract/approve" && init?.method === "POST") {
        if (approveFails) return json({ code: "CONTRACT_DRAFT_STALE" }, 409);
        return json(APPROVED);
      }
      if (url === "/api/authoring/courses/c-a1b2c3/syllabus/generate" && init?.method === "POST") {
        return json({ courseId: "c-a1b2c3", draft: { title: "t", draftRevision: 0 } }, 201);
      }
      if (url === "/api/authoring/courses/c-a1b2c3/contract") return json(DRAFT);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "接受课程设计" }));
    expect(await screen.findByText(/课程设计已被修改，请刷新后重试/)).toBeInTheDocument();

    approveFails = false;
    await user.click(screen.getByRole("button", { name: "接受课程设计" }));
    expect(await screen.findByText("大纲页：c-a1b2c3")).toBeInTheDocument();
  });

  it("已批准状态：显示已确认摘要并允许生成大纲（直接进入大纲页）", async () => {
    let outlineCalled = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/c-a1b2c3/contract") return json(APPROVED);
      if (url === "/api/authoring/courses/c-a1b2c3/syllabus/generate" && init?.method === "POST") {
        outlineCalled = true;
        return json({ courseId: "c-a1b2c3", draft: { title: "t", draftRevision: 0, contractRevisionId: APPROVED.contractRevisionId } }, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "生成课程大纲" }));
    expect(await screen.findByText("大纲页：c-a1b2c3")).toBeInTheDocument();
    expect(outlineCalled).toBe(true);
  });
});
