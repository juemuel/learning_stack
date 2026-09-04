// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SyllabusCoursePage } from "../../src/web/pages/SyllabusCoursePage.js";
import type { SyllabusCourseOverviewDTO, TeachingNorms, VersionBlueprint } from "../../src/shared/syllabus-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const OVERVIEW_URL = "/api/authoring/courses/cabc/syllabus";

const NORMS: TeachingNorms = {
  languageStyle: "简体中文、口语化、重互动",
  perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
  interactionRules: ["每课一次对话练习", "及时纠错"],
  requiredContentSections: ["例句", "练习", "小结"]
};

const BLUEPRINTS: VersionBlueprint[] = [
  {
    id: "v1",
    title: "入门篇",
    introduction: "五十音、基础问候与自我介绍。",
    learningGoal: "能完成自我介绍并书写五十音。",
    scope: "五十音、问候语、自我介绍句型",
    estimatedStudyTime: "约 2 周",
    boundaries: { professional: [], safety: [], copyright: [] }
  },
  {
    id: "v2",
    title: "旅行会话篇",
    introduction: "点餐、问路与购物的场景会话。",
    learningGoal: "能应付常见旅行场景的简单对话。",
    scope: "餐厅、交通、购物常用表达",
    estimatedStudyTime: "约 3 周",
    boundaries: { professional: [], safety: [], copyright: ["不使用第三方版权教材例句"] }
  }
];

const DRAFT_ONLY: SyllabusCourseOverviewDTO = {
  courseId: "cabc",
  title: "日语五十音入门",
  kind: "new",
  hasSnapshots: false,
  locked: false,
  expectedCurrentSyllabusRevisionId: null,
  draft: {
    title: "日语五十音入门",
    description: "面向零基础学员的日语入门大纲。",
    teachingNorms: NORMS,
    versionBlueprints: BLUEPRINTS,
    draftRevision: 2,
    userBrief: "零基础学五十音与自我介绍"
  },
  current: null
};

const ACTIVATED: SyllabusCourseOverviewDTO = {
  courseId: "cabc",
  title: "日语五十音入门",
  kind: "new",
  hasSnapshots: false,
  locked: false,
  expectedCurrentSyllabusRevisionId: "syl-abc123",
  draft: null,
  current: {
    syllabusRevisionId: "syl-abc123",
    revisionNumber: 1,
    activatedAt: "2026-09-02T03:00:00.000Z",
    baseSyllabusRevisionId: null,
    content: {
      description: "面向零基础学员的日语入门大纲（已激活）。",
      userBrief: "零基础学五十音与自我介绍",
      teachingNorms: NORMS,
      versionBlueprints: BLUEPRINTS
    }
  }
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/author/syllabus/cabc"]}>
      <Routes>
        <Route path="/author/syllabus/:courseId" element={<SyllabusCoursePage />} />
      </Routes>
    </MemoryRouter>
  );
}

function putCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([url, init]) => url === OVERVIEW_URL && init?.method === "PUT");
}

function headersOf(call: unknown[]): Record<string, string> {
  return (call[1] as RequestInit).headers as Record<string, string>;
}

describe("课程大纲页 · 草稿审阅（S-11，用例 U1–U9）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("U1 草稿态渲染（含 U9 基线：加载 role=status、label 关联、标题层级、无 S-12 入口）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    // U9：初始加载态是 role=status（非 aria-live 噪音）
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByRole("status").textContent).toContain("加载中");

    // U1：标题层级 h1 → h2 → h3
    expect(await screen.findByRole("heading", { level: 1, name: "日语五十音入门" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /大纲草稿/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "课程规范" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: /学习路线/ })).toBeInTheDocument();
    expect(screen.getByText(/状态：待审阅草稿/)).toBeInTheDocument();
    expect(screen.getByText(/你的目标：零基础学五十音与自我介绍/)).toBeInTheDocument();
    expect(screen.getByText("面向零基础学员的日语入门大纲。")).toBeInTheDocument();
    expect(screen.getByText(/新词汇 ≤ 10 个/)).toBeInTheDocument();
    expect(screen.getByText(/每课一次对话练习；及时纠错/)).toBeInTheDocument();
    expect(screen.getByText("入门篇")).toBeInTheDocument();
    expect(screen.getByText("旅行会话篇")).toBeInTheDocument();
    expect(screen.getByText(/不使用第三方版权教材例句/)).toBeInTheDocument();

    // U9：微调 textarea 通过 label 关联可寻址
    expect(screen.getByLabelText(/微调反馈/)).toBeInTheDocument();

    // 反例：未激活不出「开始 v1」；S-12 入口不提前出现
    expect(screen.queryByRole("button", { name: /开始 v1/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
  });

  it("U2 微调 happy path：PUT 带 Idempotency-Key，expectedDraftRevision 取当前草稿修订，反馈并入且蓝图 id 稳定", async () => {
    let current = DRAFT_ONLY;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { feedback: string; expectedDraftRevision: number };
        if (body.expectedDraftRevision !== current.draft?.draftRevision) return json({ code: "DRAFT_STALE" }, 409);
        current = {
          ...current,
          draft: { ...current.draft!, description: "微调后的草稿描述", draftRevision: current.draft!.draftRevision + 1 }
        };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "日语五十音入门" });
    await user.type(screen.getByLabelText(/微调反馈/), "请多安排口语练习");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    const puts = putCalls(fetchMock);
    expect(puts).toHaveLength(1);
    expect(headersOf(puts[0])["Idempotency-Key"]).toBeTruthy(); // PUT 必带 key（v2）
    const sent = JSON.parse(String(puts[0][1]?.body)) as { feedback: string; expectedDraftRevision: number };
    expect(sent).toMatchObject({ feedback: "请多安排口语练习", expectedDraftRevision: 2 });
  });

  it("U3 失败重试的 key 绑定：同反馈复用同一 key；反馈变化换新 key；输入不丢", async () => {
    let calls = 0;
    let current = DRAFT_ONLY;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        calls += 1;
        if (calls === 1) return json({ code: "INTERNAL" }, 500); // 仅第一次失败
        current = { ...current, draft: { ...current.draft!, description: "微调后的草稿描述", draftRevision: 3 } };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "日语五十音入门" });
    const feedback = screen.getByLabelText(/微调反馈/);
    await user.type(feedback, "请多安排口语练习");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));
    expect(await screen.findByRole("alert")).toBeInTheDocument(); // U9：错误面板 role=alert
    expect(screen.getByRole("alert").textContent).toContain("请求失败");

    // 重试：同反馈 → 复用同一 key；反馈文本保留
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    let puts = putCalls(fetchMock);
    expect(puts).toHaveLength(2);
    expect(headersOf(puts[1])["Idempotency-Key"]).toBe(headersOf(puts[0])["Idempotency-Key"]);

    // 反馈变化 → 换新 key
    await user.type(screen.getByLabelText(/微调反馈/), "再加复习");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));
    puts = putCalls(fetchMock);
    expect(puts).toHaveLength(3);
    expect(headersOf(puts[2])["Idempotency-Key"]).not.toBe(headersOf(puts[1])["Idempotency-Key"]);
  });

  it("U4 DRAFT_STALE：文案提示 + 自动重载到另一窗口的最新草稿（role=alert）", async () => {
    let current = DRAFT_ONLY;
    const CHANGED: SyllabusCourseOverviewDTO = {
      ...DRAFT_ONLY,
      draft: { ...DRAFT_ONLY.draft!, description: "另一窗口已更新的草稿", draftRevision: 3 }
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        current = CHANGED; // 模拟另一窗口先更新了大纲
        return json({ code: "DRAFT_STALE" }, 409);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /保存微调/ });
    await user.type(screen.getByLabelText(/微调反馈/), "改改");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("alert").textContent).toContain("草稿已在其他窗口更新");
    expect(await screen.findByText("另一窗口已更新的草稿")).toBeInTheDocument(); // 自动重载后的最新内容
  });

  it("U5 AI_UNAVAILABLE：受控文案、不自动重载（GET 恰一次）、输入保留、同反馈重试复用 key", async () => {
    let puts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        puts += 1;
        if (puts === 1) return json({ code: "AI_UNAVAILABLE", message: "未配置 AI provider" }, 503);
        return json({ ...DRAFT_ONLY, draft: { ...DRAFT_ONLY.draft!, description: "微调后的草稿描述", draftRevision: 3 } });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /保存微调/ });
    await user.type(screen.getByLabelText(/微调反馈/), "再改改");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("AI 服务暂时不可用");
    // 反例：文案不出现配置词
    expect(alert.textContent).not.toContain("AI_GATEWAY");
    // 不自动重载：GET 只发过一次
    const gets = fetchMock.mock.calls.filter(([url, init]) => url === OVERVIEW_URL && !init?.method);
    expect(gets).toHaveLength(1);
    // 输入保留 + 重试复用同 key
    expect(screen.getByLabelText(/微调反馈/)).toHaveValue("再改改");
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    const putCallsAll = putCalls(fetchMock);
    expect(headersOf(putCallsAll[1])["Idempotency-Key"]).toBe(headersOf(putCallsAll[0])["Idempotency-Key"]);
  });

  it("U6 已激活过渡形态：修订号 + 内容渲染，无任何操作入口（完整路线页属 S-12）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === OVERVIEW_URL) return json(ACTIVATED);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(await screen.findByRole("heading", { level: 2, name: /课程大纲（已激活）/ })).toBeInTheDocument();
    expect(screen.getByText(/修订 #1/)).toBeInTheDocument();
    expect(screen.getByText(/状态：已激活/)).toBeInTheDocument();
    expect(screen.getByText("面向零基础学员的日语入门大纲（已激活）。")).toBeInTheDocument();
    expect(screen.getByText(/新词汇 ≤ 10 个/)).toBeInTheDocument();
    expect(screen.getByText("入门篇")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /保存微调/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /开始 v1/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();
  });

  it("U7 锁定态：状态与说明可见，一切修改入口隐藏", async () => {
    const LOCKED: SyllabusCourseOverviewDTO = { ...ACTIVATED, hasSnapshots: true, locked: true };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === OVERVIEW_URL) return json(LOCKED);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(await screen.findByText(/状态：已锁定/)).toBeInTheDocument();
    expect(screen.getByText(/大纲已锁定/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /保存微调/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();
  });

  it("U8 整页加载失败：错误面板（role=alert）+ 重试，不白屏不吞错", async () => {
    let fail = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === OVERVIEW_URL) {
        if (fail) return json({ code: "COURSE_NOT_FOUND" }, 404);
        return json(DRAFT_ONLY);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("课程不存在或已被删除");
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByRole("heading", { name: "日语五十音入门" })).toBeInTheDocument();
  });
});
