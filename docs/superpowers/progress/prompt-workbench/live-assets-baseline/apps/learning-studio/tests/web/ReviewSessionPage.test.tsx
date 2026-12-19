// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewSessionPage } from "../../src/web/pages/ReviewSessionPage.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** 内存复习后端：两题到期队列（单选 + 自评），按服务端语义仿真。 */
function makeBackend(options: { empty?: boolean } = {}) {
  const questions = [
    { id: "v1-q-1", type: "single-choice", prompt: "核心学习目标是？", knowledgePointIds: [], reviewable: true, choices: [{ id: "c-a", text: "学会五十音" }, { id: "c-b", text: "学会语法" }] },
    { id: "v1-q-2", type: "self-check", prompt: "对照要点自评掌握情况。", knowledgePointIds: [], reviewable: false, rubric: ["能复述学习目标"] }
  ];
  let session: {
    reviewSessionId: string;
    courseId: string;
    mode: string;
    startedAt: string;
    endedAt: string | null;
    items: Array<{ itemId: string; questionId: string; sourceSnapshotId: string; answered: boolean; result: string | null }>;
  } | null = null;
  const sessionView = () => ({ session, questions });

  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (url === "/api/review/sessions" && method === "POST") {
      if (options.empty) return json({ code: "REVIEW_QUEUE_EMPTY", message: "当前没有到期的复习项" }, 404);
      if (session !== null) return json({ created: false, session: { reviewSessionId: session.reviewSessionId } });
      session = {
        reviewSessionId: "review-ses-0000000000000001",
        courseId: "cabc",
        mode: String(body.mode),
        startedAt: "2026-09-21T08:00:00Z",
        endedAt: null,
        items: [
          { itemId: "review-itm-0000000000000001", questionId: "v1-q-1", sourceSnapshotId: "snap-aaaaaaaaaaaaaaaa", answered: false, result: null },
          { itemId: "review-itm-0000000000000002", questionId: "v1-q-2", sourceSnapshotId: "snap-aaaaaaaaaaaaaaaa", answered: false, result: null }
        ]
      };
      return json({ created: true, session: { reviewSessionId: session.reviewSessionId } }, 201);
    }
    if (/\/api\/review\/sessions\/[^/]+$/.test(url) && method === "GET") {
      return json(sessionView());
    }
    const attemptMatch = /\/api\/review\/sessions\/([^/]+)\/items\/([^/]+)\/attempts$/.exec(url);
    if (attemptMatch && method === "POST") {
      const item = session!.items.find((entry) => entry.itemId === attemptMatch[2]);
      if (item === undefined) return json({ code: "REVIEW_ITEM_NOT_FOUND" }, 404);
      if (item.answered) return json({ code: "SESSION_CONFLICT" }, 409);
      let result: "pass" | "gap-found";
      if (item.questionId === "v1-q-1") result = body.answer === "c-a" ? "pass" : "gap-found";
      else result = body.selfAssessment === "gap-found" ? "gap-found" : "pass";
      item.answered = true;
      item.result = result;
      const sessionEnded = session!.items.every((entry) => entry.answered);
      if (sessionEnded) session!.endedAt = "2026-09-21T08:05:00Z";
      return json({
        result,
        judged: result === "pass" ? "correct" : "incorrect",
        feedback: result === "pass" ? "答对了！" : "再想想。",
        nextReviewAt: "2026-09-22T08:00:00Z",
        sessionEnded
      });
    }
    return json({ code: "NOT_FOUND" }, 404);
  });
}

function renderPage(mode = "review") {
  return render(
    <MemoryRouter initialEntries={[`/review/courses/cabc/sessions/${mode}`]}>
      <Routes>
        <Route path="/review/courses/:courseId/sessions/:mode" element={<ReviewSessionPage />} />
        <Route path="/review/courses/:courseId" element={<p>课程复习页</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("复习会话页（spec §7：闭卷回忆 + 即时反馈 + 结束汇总）", () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(() => cleanup());

  it("闭卷逐题：第一题只呈现题目（无 Activity 正文）；判错即时反馈 → 下一题自评 → 汇总", async () => {
    vi.stubGlobal("fetch", makeBackend());
    const user = userEvent.setup();
    renderPage();

    // 第 1/2 题：只有题目与选项（无来源正文），不出现第 2 题
    expect(await screen.findByText(/第 1\/2 题/)).toBeInTheDocument();
    expect(screen.getByText("核心学习目标是？")).toBeInTheDocument();
    expect(screen.queryByText("对照要点自评掌握情况。")).not.toBeInTheDocument();

    // 判错 → ✗ 反馈 + 下次复习时间
    await user.click(screen.getByRole("radio", { name: "学会语法" }));
    await user.click(screen.getByRole("button", { name: "提交答案" }));
    expect(await screen.findByText(/再想想/)).toBeInTheDocument();
    expect(screen.getByText(/下次复习时间/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "下一题" }));

    // 第 2 题：自评题（闭卷自评按钮）
    expect(await screen.findByText(/第 2\/2 题/)).toBeInTheDocument();
    expect(screen.getByText("对照要点自评掌握情况。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "能讲清楚（通过）" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "有缺口" }));
    expect(await screen.findByText(/已标记缺口/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "查看汇总" }));
    expect(await screen.findByText(/通过 0 · 发现缺口 2/)).toBeInTheDocument(); // 判错 + 自评缺口
    expect(screen.getByText(/v1-q-1 —— 下次复习时间/)).toBeInTheDocument();
  });

  it("中途刷新恢复：同 (courseId, mode) 幂等键 → 重放同一会话，已答题跳过", async () => {
    const backend = makeBackend();
    vi.stubGlobal("fetch", backend);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText(/第 1\/2 题/)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "学会五十音" }));
    await user.click(screen.getByRole("button", { name: "提交答案" }));
    await screen.findByText(/答对了/);
    await user.click(screen.getByRole("button", { name: "下一题" }));
    await screen.findByText(/第 2\/2 题/);
    cleanup();

    // 刷新：sessionStorage 键保留 → 同一会话 → 第一题已答，直接进入第 2 题
    renderPage();
    expect(await screen.findByText(/第 2\/2 题/)).toBeInTheDocument();
  });

  it("空队列（REVIEW_QUEUE_EMPTY）→ 空态 + 返回复习页", async () => {
    vi.stubGlobal("fetch", makeBackend({ empty: true }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText(/当前没有到期的复习项/)).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "返回复习页" }));
    expect(await screen.findByText("课程复习页")).toBeInTheDocument();
  });
});

it("mixed review chooses the item-bound question when two historical runs reuse questionId", async () => {
  const question = { id: "shared", type: "single-choice", prompt: "Historical second run question", choices: [{ id: "c", text: "Second run choice" }], knowledgePointIds: [], reviewable: true };
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => init?.method === "POST"
    ? json({ session: { reviewSessionId: "review-ses-0000000000000001" } })
    : json({ session: { reviewSessionId: "review-ses-0000000000000001", courseId: "cabc", mode: "review", startedAt: "2026-10-08T00:00:00.000Z", endedAt: null, items: [{ itemId: "first", questionId: "shared", answered: true, result: "pass" }, { itemId: "second", questionId: "shared", answered: false, result: null }] },
      questions: [{ ...question, prompt: "Wrong historical first run question" }, question],
      questionItems: [{ itemId: "first", source: { kind: "activity-snapshot", runId: "run-1111111111111111", activitySnapshotId: "act-snap-1111111111111111" }, question: { ...question, prompt: "Wrong historical first run question" } },
        { itemId: "second", source: { kind: "activity-snapshot", runId: "run-2222222222222222", activitySnapshotId: "act-snap-2222222222222222" }, question }] }));
  renderPage();
  expect(await screen.findByText("Historical second run question")).toBeInTheDocument();
  expect(screen.queryByText("Wrong historical first run question")).not.toBeInTheDocument();
});
