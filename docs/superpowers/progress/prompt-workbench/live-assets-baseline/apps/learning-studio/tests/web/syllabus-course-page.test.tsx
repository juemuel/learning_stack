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
const ACTIVATE_URL = "/api/authoring/courses/cabc/syllabus/activate";

const NORMS: TeachingNorms = {
  languageStyle: "简体中文、口语化、重互动",
  learningDesign: {
    courseMode: "legacy-course",
    learnerLevel: "既有课程（未声明层级）",
    competencyGoal: "按既有课程安排完成既定学习目标",
    competencyVerbs: ["完成"],
    progression: [],
    learningUnit: { label: "版本", rationale: "沿用既有课程结构", expectedScope: "既有课程的版本范围" },
    assessment: { purpose: "检验阶段学习成果", formats: [], relationshipPattern: "unspecified", feedbackMode: "rule" },
    contentPolicy: {
      requiredSections: ["例句", "练习", "小结"],
      optionalSections: [],
      excludedSections: [],
      loadRules: [
        { metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: 10, unit: "entries" },
        { metric: "grammar-pattern-count", target: "grammar-pattern", maximum: 2, unit: "blocks" }
      ]
    },
    interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: false, progressionRule: "complete-current-activity-before-next" },
    masteryPolicy: {
      completionEvidence: ["activity-completion"],
      masteryEvidence: ["explicit-review"],
      reviewTrigger: "incorrect-or-low-confidence",
      promotionRule: "completion-does-not-imply-mastery"
    },
    grounding: { userSources: [], authorityBoundary: "无（历史课程，不追溯）", freshnessRequirement: "无" }
  },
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

/** fork 溯源形态：rev-2 由 rev-1 微调而来。 */
const ACTIVATED_FORK: SyllabusCourseOverviewDTO = {
  ...ACTIVATED,
  current: {
    ...ACTIVATED.current!,
    revisionNumber: 2,
    baseSyllabusRevisionId: "syl-0000abc"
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

function activateCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([url, init]) => url === ACTIVATE_URL && init?.method === "POST");
}

function headersOf(call: unknown[]): Record<string, string> {
  return (call[1] as RequestInit).headers as Record<string, string>;
}

describe("课程大纲页（S-11 回归 U1–U9 + S-12 激活/路线页 V1–V8）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("U1 草稿态渲染（含 U9 基线：加载 role=status、label 关联、标题层级）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(screen.getByRole("status").textContent).toContain("加载中");
    expect(await screen.findByRole("heading", { level: 1, name: "日语五十音入门" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /大纲草稿/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "课程规范" })).toBeInTheDocument();
    expect(screen.getByText(/状态：待审阅草稿/)).toBeInTheDocument();
    expect(screen.getByText(/你的目标：零基础学五十音与自我介绍/)).toBeInTheDocument();
    expect(screen.getByText("面向零基础学员的日语入门大纲。")).toBeInTheDocument();
    expect(screen.getByText(/新词汇 ≤ 10 entries/)).toBeInTheDocument();
    expect(screen.getByText(/每课一次对话练习；及时纠错/)).toBeInTheDocument();
    expect(screen.getByLabelText(/微调反馈/)).toBeInTheDocument();

    // 反例（S-12 后仍不出现于草稿态）：开始按钮与 fork 入口
    expect(screen.queryByRole("button", { name: /开始 v1/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
  });

  it("U2 微调 happy path：PUT 带 Idempotency-Key，expectedDraftRevision 取当前草稿修订", async () => {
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
    expect(headersOf(puts[0])["Idempotency-Key"]).toBeTruthy();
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
        if (calls === 1) return json({ code: "INTERNAL" }, 500);
        current = { ...current, draft: { ...current.draft!, description: "微调后的草稿描述", draftRevision: 3 } };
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
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("alert").textContent).toContain("请求失败");

    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    let puts = putCalls(fetchMock);
    expect(puts).toHaveLength(2);
    expect(headersOf(puts[1])["Idempotency-Key"]).toBe(headersOf(puts[0])["Idempotency-Key"]);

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
        current = CHANGED;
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
    expect(await screen.findByText("另一窗口已更新的草稿")).toBeInTheDocument();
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
    expect(alert.textContent).not.toContain("AI_GATEWAY");
    const gets = fetchMock.mock.calls.filter(([url, init]) => url === OVERVIEW_URL && !init?.method);
    expect(gets).toHaveLength(1);
    expect(screen.getByLabelText(/微调反馈/)).toHaveValue("再改改");
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    const putCallsAll = putCalls(fetchMock);
    expect(headersOf(putCallsAll[1])["Idempotency-Key"]).toBe(headersOf(putCallsAll[0])["Idempotency-Key"]);
  });

  it("V1 草稿态激活入口：主按钮可用 + 修订说明（S-11 反例按 V1 升级为正向）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(await screen.findByRole("button", { name: /激活大纲/ })).toBeEnabled();
    expect(screen.getByText(/激活后成为课程的修订 #1/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
  });

  it("V2 激活 happy path：POST 带令牌与草稿修订 → 已激活路线页（开始按钮禁用）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      if (url === "/api/courses/cabc/versions") {
        return json({
          courseId: "cabc",
          syllabusRevisionId: "syl-abc123",
          versions: [
            { blueprintId: "v1", title: "入门篇", hasSnapshot: true, completed: false },
            { blueprintId: "v2", title: "旅行会话篇", hasSnapshot: false, completed: false }
          ]
        });
      }
      if (url === ACTIVATE_URL && init?.method === "POST") return json({ courseId: "cabc", overview: ACTIVATED });
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /激活大纲/ });
    await user.click(screen.getByRole("button", { name: /激活大纲/ }));

    expect(await screen.findByRole("heading", { level: 2, name: /课程大纲（已激活）/ })).toBeInTheDocument();
    expect(screen.getByText(/修订 #1/)).toBeInTheDocument();
    expect(screen.getByText(/状态：已激活/)).toBeInTheDocument();
    expect(screen.getByText("面向零基础学员的日语入门大纲（已激活）。")).toBeInTheDocument();
    expect(screen.getByText(/尚未生成任何版本快照/)).toBeInTheDocument();

    // S-B 解锁：v1 已生成 → 继续 v1；v2 未生成 → 开始 v2（学习页入口）
    const continueV1 = screen.getByRole("link", { name: "继续 v1" });
    expect(continueV1).toHaveAttribute("href", "/learn/courses/cabc/versions/v1");
    const startV2 = screen.getByRole("link", { name: "开始 v2" });
    expect(startV2).toHaveAttribute("href", "/learn/courses/cabc/versions/v2");
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();

    const posts = activateCalls(fetchMock);
    expect(posts).toHaveLength(1);
    expect(headersOf(posts[0])["Idempotency-Key"]).toBeTruthy();
    const sent = JSON.parse(String(posts[0][1]?.body)) as { expectedCurrentSyllabusRevisionId: string | null; expectedDraftRevision: number };
    expect(sent).toEqual({ expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 2, runtimeMode: "version-snapshot" });
  });

  it("selects adaptive before activation and shows its frozen mode", async () => {
    const adaptive = {...ACTIVATED, locked:true, current:{...ACTIVATED.current!, runtimeMode:"adaptive-activity" as const, content:{...ACTIVATED.current!.content,runtimeMode:"adaptive-activity" as const}}};
    const fetchMock = vi.fn(async (input:RequestInfo|URL,init?:RequestInit) => {
      if (String(input) === OVERVIEW_URL) return json(DRAFT_ONLY);
      if (String(input) === ACTIVATE_URL) return json({courseId:"cabc",overview:adaptive});
      return json({versions:[]});
    });
    vi.stubGlobal("fetch",fetchMock);
    const user=userEvent.setup();renderPage();
    const legacy=await screen.findByRole("radio",{name:"整版学习"});
    expect(legacy).toBeChecked();
    await user.click(screen.getByRole("radio",{name:"逐 Activity 学习"}));
    await user.click(screen.getByRole("button",{name:"激活大纲"}));
    expect(await screen.findByText("学习模式：逐 Activity 学习（已冻结）")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(JSON.parse(String(activateCalls(fetchMock)[0][1]?.body)).runtimeMode).toBe("adaptive-activity");
  });
  it("changed mode after failed activation gets a new key", async () => {
    const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      if(String(input)===OVERVIEW_URL)return json(DRAFT_ONLY);
      if(String(input)===ACTIVATE_URL)return json({code:"INTERNAL"},500);
      return json({},404);
    });
    vi.stubGlobal("fetch",fetchMock);
    const user=userEvent.setup();renderPage();
    await screen.findByRole("button",{name:"激活大纲"});
    await user.click(screen.getByRole("button",{name:"激活大纲"}));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("radio",{name:"逐 Activity 学习"}));
    await user.click(screen.getByRole("button",{name:"激活大纲"}));
    await screen.findByRole("alert");
    const calls=activateCalls(fetchMock);
    expect(headersOf(calls[0])["Idempotency-Key"]).not.toBe(headersOf(calls[1])["Idempotency-Key"]);
  });

  it("V3 激活失败重试：同令牌同修订复用同一 key（ref 防闭包旧值）", async () => {
    let posts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      if (url === ACTIVATE_URL && init?.method === "POST") {
        posts += 1;
        if (posts === 1) return json({ code: "INTERNAL" }, 500);
        return json({ courseId: "cabc", overview: ACTIVATED });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /激活大纲/ });
    await user.click(screen.getByRole("button", { name: /激活大纲/ }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByRole("heading", { name: /课程大纲（已激活）/ })).toBeInTheDocument();
    const all = activateCalls(fetchMock);
    expect(all).toHaveLength(2);
    expect(headersOf(all[1])["Idempotency-Key"]).toBe(headersOf(all[0])["Idempotency-Key"]);
  });

  it("V4 SYLLABUS_CHANGED：文案 + 自动刷新为已激活态", async () => {
    let current = DRAFT_ONLY;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === ACTIVATE_URL && init?.method === "POST") {
        current = ACTIVATED; // 另一窗口先激活成功
        return json({ code: "SYLLABUS_CHANGED" }, 409);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /激活大纲/ });
    await user.click(screen.getByRole("button", { name: /激活大纲/ }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("alert").textContent).toContain("大纲已在其他窗口变更");
    expect(await screen.findByRole("heading", { name: /课程大纲（已激活）/ })).toBeInTheDocument(); // 重载后为已激活态
  });

  it("V5 fork 微调：已激活（无快照、含溯源行）→ expectedDraftRevision=0 → 回到草稿审阅态", async () => {
    let current = ACTIVATED_FORK;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === "/api/courses/cabc/versions") {
        return json({
          courseId: "cabc",
          syllabusRevisionId: "syl-abc123",
          versions: [
            { blueprintId: "v1", title: "入门篇", hasSnapshot: true, completed: false },
            { blueprintId: "v2", title: "旅行会话篇", hasSnapshot: false, completed: false }
          ]
        });
      }
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { expectedDraftRevision: number };
        if (body.expectedDraftRevision !== 0) return json({ code: "DRAFT_STALE" }, 409);
        current = {
          ...ACTIVATED_FORK,
          draft: {
            title: ACTIVATED_FORK.title,
            description: "微调后的新草稿",
            teachingNorms: ACTIVATED_FORK.current!.content.teachingNorms,
            versionBlueprints: ACTIVATED_FORK.current!.content.versionBlueprints,
            draftRevision: 1,
            userBrief: ACTIVATED_FORK.current!.content.userBrief
          }
        };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { name: /课程大纲（已激活）/ })).toBeInTheDocument();
    expect(screen.getByText(/修订 #2/)).toBeInTheDocument();
    expect(screen.getByText(/由 syl-0000abc 微调而来/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "继续 v1" })).toHaveAttribute("href", "/learn/courses/cabc/versions/v1");
    expect(screen.getByText(/尚未生成任何版本快照/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /微调当前大纲/ }));
    await user.type(screen.getByLabelText(/微调反馈（从当前激活大纲派生新的工作副本）/), "请增加旅行场景");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByRole("heading", { name: /大纲草稿/ })).toBeInTheDocument();
    expect(screen.getByText("微调后的新草稿")).toBeInTheDocument();
    const puts = putCalls(fetchMock);
    const sent = JSON.parse(String(puts[0][1]?.body)) as { expectedDraftRevision: number };
    expect(sent.expectedDraftRevision).toBe(0);
  });

  it("V7 锁定态：版本入口可查看完成详情；一切修改入口隐藏", async () => {
    const LOCKED: SyllabusCourseOverviewDTO = { ...ACTIVATED, hasSnapshots: true, locked: true };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === OVERVIEW_URL) return json(LOCKED);
      if (url === "/api/courses/cabc/versions") {
        return json({
          courseId: "cabc",
          syllabusRevisionId: "syl-abc123",
          versions: [
            { blueprintId: "v1", title: "入门篇", hasSnapshot: true, completed: true },
            { blueprintId: "v2", title: "旅行会话篇", hasSnapshot: true, completed: true }
          ]
        });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(await screen.findByText(/状态：已锁定/)).toBeInTheDocument();
    expect(screen.getByText(/大纲已锁定/)).toBeInTheDocument();
    const details = await screen.findAllByRole("link", { name: "已完成 · 查看详情" });
    expect(details.map(link => link.getAttribute("href"))).toEqual(["/learn/courses/cabc/versions/v1/details", "/learn/courses/cabc/versions/v2/details"]);
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /保存微调/ })).not.toBeInTheDocument();
  });

  it("S-D 复习接入：已完成版本行显示掌握摘要，有到期/错题时替换禁用提示为复习入口", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === OVERVIEW_URL) return json(ACTIVATED);
      if (url === "/api/courses/cabc/versions") {
        return json({
          courseId: "cabc",
          syllabusRevisionId: "syl-abc123",
          versions: [
            { blueprintId: "v1", title: "入门篇", hasSnapshot: true, completed: true },
            { blueprintId: "v2", title: "旅行会话篇", hasSnapshot: false, completed: false }
          ]
        });
      }
      if (url === "/api/review/courses/cabc/summary") {
        return json({ courseId: "cabc", pending: 2, due: 3, mastered: 1, needsReview: 1, wrongAnswerOpen: 1 });
      }
      if (url === "/api/courses/cabc/mastery") {
        return json({
          courseId: "cabc",
          versions: [{ blueprintId: "v1", total: 6, mastered: 1, pending: 4, needsReview: 1 }]
        });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    // v1 已完成 + 有到期项 → 「已完成 · 去复习」链接（替换原禁用按钮）+ 掌握摘要
    const reviewEntry = await screen.findByRole("link", { name: /已完成 · 去复习/ });
    expect(reviewEntry).toHaveAttribute("href", "/review/courses/cabc");
    expect(screen.getByText(/掌握 1\/6 · 待复习 1/)).toBeInTheDocument();
    // 未完成版本不受影响
    expect(screen.getByRole("link", { name: "开始 v2" })).toBeInTheDocument();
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
    expect(screen.getByRole("link", { name: "返回课程库" })).toHaveAttribute("href", "/author/courses");
  });
});
