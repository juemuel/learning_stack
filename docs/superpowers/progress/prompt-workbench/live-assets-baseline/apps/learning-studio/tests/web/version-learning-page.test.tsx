// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VersionLearningPage } from "../../src/web/pages/VersionLearningPage.js";

/** 内存学习后端：按服务端语义的最小仿真（会话/判定/完成/生成 Job）。 */
const defaultQuestions = [
  {
    id: "v1-q-1",
    type: "single-choice",
    prompt: "核心学习目标是？",
    feedback: { correct: "答对了！", incorrect: "再想想。" },
    knowledgePointIds: [],
    reviewable: true,
    choices: [
      { id: "c-a", text: "学会五十音" },
      { id: "c-b", text: "学会语法" }
    ],
    correctChoiceId: "c-a"
  },
  {
    id: "v1-q-2",
    type: "single-choice",
    prompt: "内容范围是？",
    feedback: { correct: "正确。", incorrect: "范围不对。" },
    knowledgePointIds: [],
    reviewable: true,
    choices: [
      { id: "c-a", text: "清音与拗音" },
      { id: "c-b", text: "汉字" }
    ],
    correctChoiceId: "c-a"
  }
];

const defaultActivities = [
  {
    id: "v1-act-1",
    title: "概念导入",
    kind: "orientation",
    purpose: "建立概念地基",
    contentBlocks: [
      { type: "heading", blockId: "b1", level: 1, text: "概念讲解" },
      { type: "prose", blockId: "b2", paragraphs: ["五十音是日语的地基。"] }
    ],
    questionBindings: [],
    completionRule: { type: "content-read" }
  },
  {
    id: "v1-act-2",
    title: "核心练习",
    kind: "practice",
    purpose: "检验掌握",
    contentBlocks: [{ type: "prose", blockId: "b3", paragraphs: ["回答以下问题。"] }],
    questionBindings: [
      { bindingId: "v1-bind-1", questionId: "v1-q-1", placement: "activity-end", required: true, order: 0 },
      { bindingId: "v1-bind-2", questionId: "v1-q-2", placement: "activity-end", required: true, order: 1 }
    ],
    completionRule: { type: "required-questions-correct" }
  }
];

function makeBackend(
  options: {
    withSnapshot?: boolean;
    failGeneration?: boolean;
    /** 覆盖活动集（轨道/退化/锚点夹具）；缺省 = 既有两活动基线。 */
    activitiesOverride?: typeof defaultActivities;
    /** 会话创建时预设进度（activityId → state）。 */
    initialProgress?: Record<string, string>;
    /** 覆盖题库（锚点题夹具用）。 */
    questionsOverride?: typeof defaultQuestions;
    /** attempts 端点响应附带的 judgedBy（AI 判定徽标用例）。 */
    attemptJudgedBy?: string;
    /** /versions 列表中 v1 的生成状态（默认已就绪）。 */
    generationStatus?: string;
  } = {}
) {
  let withSnapshot = options.withSnapshot ?? true;
  let failGeneration = options.failGeneration ?? false;
  const activities = (options.activitiesOverride ?? defaultActivities) as typeof defaultActivities;
  const initialProgress = options.initialProgress ?? {};
  const questionsFull = options.questionsOverride ?? defaultQuestions;
  let jobPollCalls = 0;
  let snapshotId = withSnapshot ? "snap-aaaaaaaaaaaaaaaa" : "";
  let session: {
    sessionId: string;
    lastActivityId: string;
    activityProgress: Array<{ activityId: string; state: string }>;
    attempts: Array<{ attemptId: string; bindingId: string; questionId: string; activityId: string; result: string; submittedAt: string }>;
    startedAt: string;
    endedAt: string | null;
  } | null = null;
  const completed: string[] = [];
  const correctBindings = new Set<string>();
  let generationCalls = 0;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  const handler = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    // 版本状态列表（2026-09-24：学习页一次性读取；带逐版本生成状态）
    if (url === "/api/courses/cabc/versions" && method === "GET") {
      return json({
        courseId: "cabc",
        syllabusRevisionId: "syl-x",
        versions: [
          { blueprintId: "v1", title: "概念导入", hasSnapshot: withSnapshot, completed: false, generationStatus: withSnapshot ? "succeeded" : (options.generationStatus ?? "queued") },
          { blueprintId: "v2", title: "核心练习", hasSnapshot: false, completed: false, generationStatus: "not-started" }
        ]
      });
    }
    if (/\/generation-jobs\//.test(url) && method === "GET") jobPollCalls += 1;

    // 生成（SB-12 流程：404 后触发；始终 202 queued，由轮询出结果）
    if (url === "/api/courses/cabc/versions/v1/generation" && method === "POST") {
      generationCalls += 1;
      if (!withSnapshot) {
        snapshotId = "snap-bbbbbbbbbbbbbbbb";
        withSnapshot = true; // 成功路径：快照就位
      }
      return json({ jobId: `job-g-${generationCalls}`, status: "queued" }, 202);
    }
    if (/\/generation-jobs\/job-g-\d+$/.test(url)) {
      if (failGeneration && generationCalls === 1) {
        return json({ jobId: "job-g-1", status: "failed", errorCode: "AI_UNAVAILABLE" });
      }
      return json({ jobId: "job-g-x", status: "succeeded", snapshotId });
    }
    if (/\/generation-jobs\/job-g-\d+\/retry$/.test(url) && method === "POST") {
      failGeneration = false; // 重试后生成成功（测试语义：attempt 2 成功）
      return json({ jobId: "job-g-1", status: "queued" });
    }

    // 会话
    if (url === "/api/learning/sessions" && method === "POST") {
      if (!withSnapshot && generationCalls === 0) return json({ code: "VERSION_NOT_FOUND" }, 404);
      if (session !== null && session.endedAt === null) return json({ created: false, session });
      session = {
        sessionId: `sess-${Math.random().toString(16).slice(2, 18).padEnd(16, "0")}`,
        lastActivityId: activities.find((activity) => initialProgress[activity.id] !== "completed")?.id ?? activities[0]!.id,
        activityProgress: activities.map((activity) => ({ activityId: activity.id, state: initialProgress[activity.id] ?? "not-started" })),
        attempts: [],
        startedAt: "2026-09-05T00:00:00.000Z",
        endedAt: null
      };
      return json({ created: true, session });
    }
    const viewMatch = /\/api\/learning\/sessions\/(sess-[0-9a-f]+)$/.exec(url);
    if (viewMatch && method === "GET") {
      if (session === null || viewMatch[1] !== session.sessionId) return json({ code: "SESSION_NOT_FOUND" }, 404);
      const sanitized = questionsFull.map(({ correctChoiceId: _c, feedback: _f, ...rest }) => {
        void _c;
        void _f;
        return rest;
      });
      return json({ session, activities, questions: sanitized });
    }
    const attemptMatch = /\/api\/learning\/sessions\/(sess-[0-9a-f]+)\/question-bindings\/([^/]+)\/attempts/.exec(url);
    if (attemptMatch && method === "POST") {
      const bindingId = attemptMatch[2];
      const question = questionsFull.find((q) => q.id === `v1-q-${bindingId.endsWith("1") ? "1" : "2"}`)!;
      const result = body.answer === question.correctChoiceId ? "correct" : "incorrect";
      session!.attempts.push({
        attemptId: `att-${Math.random().toString(16).slice(2)}`,
        bindingId,
        questionId: question.id,
        activityId: "v1-act-2",
        result,
        submittedAt: "2026-09-05T00:01:00.000Z"
      });
      let activityCompleted = false;
      if (result === "correct") {
        correctBindings.add(bindingId);
        const required = activities[1].questionBindings.filter((b) => b.required);
        if (required.every((b) => correctBindings.has(b.bindingId))) {
          activityCompleted = true;
          const entry = session!.activityProgress.find((p) => p.activityId === "v1-act-2")!;
          entry.state = "completed";
        }
      }
      const progressEntry = session!.activityProgress.find((p) => p.activityId === "v1-act-2")!;
      if (progressEntry.state === "not-started") progressEntry.state = "in-progress";
      return json({
        result,
        feedback: result === "correct" ? question.feedback.correct : question.feedback.incorrect,
        activityCompleted,
        ...(options.attemptJudgedBy === undefined ? {} : { judgedBy: options.attemptJudgedBy })
      });
    }
    const completeMatch = /\/api\/learning\/sessions\/(sess-[0-9a-f]+)\/activities\/([^/]+)\/complete/.exec(url);
    if (completeMatch && method === "POST") {
      const activityId = completeMatch[2];
      if (activityId === "v1-act-2" && activities[1].questionBindings.filter((b) => b.required).some((b) => !correctBindings.has(b.bindingId))) {
        return json({ code: "VERSION_INCOMPLETE" }, 409);
      }
      completed.push(activityId);
      const entry = session!.activityProgress.find((p) => p.activityId === activityId)!;
      entry.state = "completed";
      return json({ activityId, completed: true });
    }
    if (/\/complete-version$/.test(url) && method === "POST") {
      // 与真实服务端同构：完成推导自会话 activityProgress（而非独立数组）
      if (session === null || !session.activityProgress.every((entry) => entry.state === "completed")) {
        return json({ code: "VERSION_INCOMPLETE" }, 409);
      }
      session!.endedAt = "2026-09-05T01:00:00.000Z";
      return json({ completed: true, endedAt: session!.endedAt, nextBlueprintId: "v2" });
    }
    return json({ code: "NOT_FOUND" }, 404);
  };
  return { handler, stats: { get generationCalls() { return generationCalls; }, get jobPollCalls() { return jobPollCalls; } } };
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/learn/courses/cabc/versions/v1"]}>
      <Routes>
        <Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage />} />
        <Route path="/author/syllabus/:courseId" element={<p>大纲页</p>} />
        <Route path="/learn/courses/cabc/versions/v2" element={<p>下一版本 v2</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("版本学习页（SB-12）", () => {
  let backend: ReturnType<typeof makeBackend>;

  beforeEach(() => {
    window.sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
  });

    it("无快照且后台生成中 → 静态提示，零 generation POST、零 Job 轮询（2026-09-24 预生成）", async () => {
    backend = makeBackend({ withSnapshot: false, generationStatus: "running" });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    renderPage();

    expect(await screen.findByText(/内容正在后台生成/)).toBeInTheDocument();
    expect(backend.stats.generationCalls).toBe(0);
    expect(backend.stats.jobPollCalls).toBe(0);
  });

  it("生成失败 → 显示失败原因与返回入口；零 POST 零轮询", async () => {
    backend = makeBackend({ withSnapshot: false, generationStatus: "failed" });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    renderPage();

    expect(await screen.findByText(/内容生成失败/)).toBeInTheDocument();
    expect(backend.stats.generationCalls).toBe(0);
    expect(backend.stats.jobPollCalls).toBe(0);
  });

  it("not-started → 提示尚未开始生成并引导返回总览", async () => {
    backend = makeBackend({ withSnapshot: false, generationStatus: "not-started" });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    renderPage();

    expect(await screen.findByText(/尚未开始生成/)).toBeInTheDocument();
    expect(backend.stats.generationCalls).toBe(0);
  });

  it("学习流：content-read 完成按钮 → 题目先错后对 → Activity 自动完成 → 完成版本 → 完成页（解锁 v2）", async () => {
    backend = makeBackend();
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    const user = userEvent.setup();
    renderPage();

    // 活动 1（content-read）
    expect(await screen.findByRole("heading", { name: /概念导入/ })).toBeInTheDocument();
    expect(screen.getByText("五十音是日语的地基。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "我已读完，继续" }));

    // 活动 2（required-questions-correct，两道必做单选）
    expect(await screen.findByRole("heading", { name: /核心练习/ })).toBeInTheDocument();
    const submitButtons = () => screen.getAllByRole("button", { name: "提交答案" });

    await user.click(screen.getAllByRole("radio", { name: "学会语法" })[0]);
    await user.click(submitButtons()[0]);
    expect(await screen.findByText(/再想想/)).toBeInTheDocument();

    await user.click(screen.getAllByRole("radio", { name: "学会五十音" })[0]);
    await user.click(submitButtons()[0]);
    expect(await screen.findByText(/答对了/)).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "清音与拗音" }));
    await user.click(submitButtons()[1]);
    const reviewToggles = await screen.findAllByRole("button", { name: "展开回看" });
    expect(reviewToggles.length).toBe(2); // 两活动均完成并折叠为回看行

    await user.click(screen.getByRole("button", { name: "完成本版本" }));
    expect(await screen.findByText(/版本完成/)).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /开始下一版本 v2/ }));
    expect(await screen.findByText("下一版本 v2")).toBeInTheDocument();
  });

  it("刷新恢复：同一浏览器会话 key 复用 → 回到进行中的会话（断点在活动 2）", async () => {
    backend = makeBackend();
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: /概念导入/ });
    await user.click(screen.getByRole("button", { name: "我已读完，继续" }));
    await screen.findByRole("heading", { name: /核心练习/ });
    cleanup();

    // 「刷新」：重新挂载（sessionStorage 保留 → 同一幂等键 → 服务端恢复同一会话）
    renderPage();
    expect(await screen.findByRole("heading", { name: /核心练习/ })).toBeInTheDocument();
    // 已完成活动保留渲染（已完成标记），当前活动 = 核心练习
    expect(screen.getByText(/v1-act-1/)).toHaveTextContent("已完成");
  });

    it("预生成就位 → 直接进入学习流（零 POST）", async () => {
    backend = makeBackend({ withSnapshot: true });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    renderPage();

    expect(await screen.findByRole("heading", { name: /概念导入/ })).toBeInTheDocument();
    expect(backend.stats.generationCalls).toBe(0);
    expect(backend.stats.jobPollCalls).toBe(0);
  });
});

describe("Activity 轨道与单 Activity 退化（Task 1）", () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  const fourActivities = [
    ...defaultActivities.slice(0, 1),
    {
      id: "v1-act-2",
      title: "词汇积累",
      kind: "orientation",
      purpose: "积累第一批词汇",
      contentBlocks: [{ type: "prose", blockId: "b4", paragraphs: ["学习基础词汇。"] }],
      questionBindings: [],
      completionRule: { type: "content-read" }
    },
    { ...defaultActivities[1]!, id: "v1-act-3" },
    {
      id: "v1-act-4",
      title: "拓展延伸",
      kind: "practice",
      purpose: "综合运用",
      contentBlocks: [{ type: "prose", blockId: "b5", paragraphs: ["拓展内容。"] }],
      questionBindings: [],
      completionRule: { type: "content-read" }
    }
  ];

  it("多活动版本渲染学习步骤轨道：已完成可回看、当前高亮、未解锁不可点", async () => {
    const backend = makeBackend({
      activitiesOverride: fourActivities as never,
      initialProgress: { "v1-act-1": "completed", "v1-act-2": "completed" }
    });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    renderPage();

    const rail = await screen.findByRole("list", { name: /学习步骤/ });
    expect(rail).toBeInTheDocument();
    expect(screen.getByText(/进度：2\/4 个活动已完成/)).toBeInTheDocument();

    // 已完成项 = 可点按钮（回看滚动）
    expect(screen.getByRole("button", { name: /概念导入/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /词汇积累/ })).toBeEnabled();

    // 当前项高亮
    expect(screen.getByText("当前 · 核心练习").className).toContain("rail-current");

    // 未解锁项：非按钮、aria-disabled
    expect(screen.queryByRole("button", { name: /拓展延伸/ })).not.toBeInTheDocument();
    const locked = screen.getByText("拓展延伸");
    expect(locked).toHaveAttribute("aria-disabled", "true");
  });

  it("单活动版本：无轨道、无进度计数，内容直达且可完成", async () => {
    const singleActivity = [defaultActivities[0]];
    const backend = makeBackend({ activitiesOverride: singleActivity as never });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    renderPage();

    expect(await screen.findByText("五十音是日语的地基。")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: /学习步骤/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/个活动已完成/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "我已读完，继续" })).toBeInTheDocument();
  });
});

describe("锚点题就地渲染（Task 2）", () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  const anchoredQuestions = [
    {
      id: "v1-q-1",
      type: "short-answer",
      prompt: "立即回忆：锚定块 B 讲了什么？",
      feedback: { correct: "对。", incorrect: "再想想锚定块 B。" },
      knowledgePointIds: [],
      reviewable: true,
      accepted: { normalize: "trim", values: ["B 的内容"], aiEnhanceFeedback: false }
    },
    {
      id: "v1-q-2",
      type: "single-choice",
      prompt: "收尾题：本活动的主线是？",
      feedback: { correct: "正确。", incorrect: "不对。" },
      knowledgePointIds: [],
      reviewable: true,
      choices: [
        { id: "c-a", text: "锚点与收尾" },
        { id: "c-b", text: "其他" }
      ],
      correctChoiceId: "c-a"
    }
  ];

  const anchoredActivity = [
    {
      id: "v1-act-1",
      title: "锚点演示",
      kind: "orientation",
      purpose: "验证锚点题位置",
      contentBlocks: [
        { type: "prose", blockId: "blk-a", paragraphs: ["锚定块 A 的内容。"] },
        { type: "prose", blockId: "blk-b", paragraphs: ["锚定块 B 的内容。"] },
        { type: "prose", blockId: "blk-c", paragraphs: ["锚定块 C 的内容。"] }
      ],
      questionBindings: [
        { bindingId: "v1-bind-anchor", questionId: "v1-q-1", placement: { anchorBlockId: "blk-b" }, required: true, order: 0 },
        { bindingId: "v1-bind-end", questionId: "v1-q-2", placement: "activity-end", required: true, order: 1 }
      ],
      completionRule: { type: "required-questions-correct" }
    }
  ];

  it("锚点题渲染在锚定块之后、后续块之前；activity-end 题在全部块之后；两者均可作答", async () => {
    const backend = makeBackend({ activitiesOverride: anchoredActivity as never, questionsOverride: anchoredQuestions as never });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    renderPage();

    const blockA = await screen.findByText(/锚定块 A 的内容/);
    const blockB = await screen.findByText(/锚定块 B 的内容/);
    const blockC = await screen.findByText(/锚定块 C 的内容/);
    const anchoredPrompt = await screen.findByText(/立即回忆：锚定块 B/);
    const endPrompt = await screen.findByText(/收尾题/);

    expect(blockB.compareDocumentPosition(anchoredPrompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(anchoredPrompt.compareDocumentPosition(blockC) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(blockC.compareDocumentPosition(endPrompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    void blockA;
    // 两者均可作答（锚点题 + 收尾题各一个提交按钮）
    expect(screen.getAllByRole("button", { name: "提交答案" })).toHaveLength(2);
    expect(screen.getByRole("textbox")).toBeInTheDocument(); // short-answer 输入框
  });

  it("已完成活动默认折叠、不渲染题目；展开回看仅显示内容块（防回归）", async () => {
    const backend = makeBackend({ initialProgress: { "v1-act-1": "completed" } });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("核心练习")).toBeInTheDocument();
    // act-1（概念导入）已完成：默认折叠——内容块不可见
    expect(screen.getByRole("heading", { name: /概念导入.*已完成/ })).toBeInTheDocument();
    expect(screen.queryByText("五十音是日语的地基。")).not.toBeInTheDocument();

    // 展开回看：内容块出现，但无任何作答控件（题目不回放）
    await user.click(screen.getByRole("button", { name: "展开回看" }));
    expect(screen.getByText("五十音是日语的地基。")).toBeInTheDocument();
    const doneSection = screen.getByRole("heading", { name: /概念导入.*已完成/ }).closest("div");
    expect(doneSection?.querySelectorAll("input").length ?? 0).toBe(0);
    expect(doneSection?.textContent).toContain("✓ 本活动已完成");
  });
});

describe("AI 判定徽标（Task 4：judgedBy 标注，仅 AI 时显示）", () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("attempts 响应带 judgedBy: ai → 反馈区出现「AI 判定」徽标", async () => {
    const backend = makeBackend({ attemptJudgedBy: "ai" });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    const user = userEvent.setup();
    renderPage();

    // 进入 act-2（核心练习）：先完成 act-1 的阅读
    await screen.findByText(/概念讲解/);
    await user.click(screen.getByRole("button", { name: "我已读完，继续" }));

    // 答错必做单选 → 反馈出现且带 AI 判定徽标
    await user.click((await screen.findAllByRole("radio", { name: "学会语法" }))[0]);
    await user.click(screen.getAllByRole("button", { name: "提交答案" })[0]);
    expect(await screen.findByText(/再想想/)).toBeInTheDocument();
    expect(screen.getByText("AI 判定")).toBeInTheDocument();
  });

  it("无字段或 rule → 不出现徽标", async () => {
    const backend = makeBackend({ attemptJudgedBy: "rule" });
    globalThis.fetch = vi.spyOn(globalThis, "fetch").mockImplementation(backend.handler) as unknown as typeof fetch;
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(/概念讲解/);
    await user.click(screen.getByRole("button", { name: "我已读完，继续" }));
    await user.click((await screen.findAllByRole("radio", { name: "学会语法" }))[0]);
    await user.click(screen.getAllByRole("button", { name: "提交答案" })[0]);
    expect(await screen.findByText(/再想想/)).toBeInTheDocument();
    expect(screen.queryByText("AI 判定")).not.toBeInTheDocument();
  });
});
