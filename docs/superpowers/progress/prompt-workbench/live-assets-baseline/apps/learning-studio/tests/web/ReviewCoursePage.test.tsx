// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewCoursePage } from "../../src/web/pages/ReviewCoursePage.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function makeBackend(summary: Record<string, number> | null, mastery: unknown[] | null) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/review/courses/cabc/summary") {
      if (summary === null) return json({ code: "NOT_FOUND" }, 404);
      return json({ courseId: "cabc", ...summary });
    }
    if (url === "/api/courses/cabc/mastery") {
      if (mastery === null) return json({ code: "NOT_FOUND" }, 404);
      return json({ courseId: "cabc", versions: mastery });
    }
    return json({ code: "NOT_FOUND" }, 404);
  });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/review/courses/cabc"]}>
      <Routes>
        <Route path="/review/courses/:courseId" element={<ReviewCoursePage />} />
        <Route path="/review/courses/:courseId/sessions/:mode" element={<p>复习会话页</p>} />
        <Route path="/author/syllabus/:courseId" element={<p>课程大纲页</p>} />
      </Routes>
    </MemoryRouter>
  );
}

afterEach(() => cleanup());

describe("课程复习页（spec §7：队列摘要 + 两个入口）", () => {
  it("有到期项 → 「开始复习」可点并跳转；有错题 → 「错题重练」可点", async () => {
    vi.stubGlobal(
      "fetch",
      makeBackend({ pending: 4, due: 3, mastered: 2, needsReview: 1, wrongAnswerOpen: 1 }, [
        { blueprintId: "v1", total: 6, mastered: 2, pending: 3, needsReview: 1 }
      ])
    );
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("3 题", { selector: "dd" })).toBeInTheDocument(); // 到期复习
    expect(screen.getByText(/掌握 2\/6 · 待复习 1/)).toBeInTheDocument(); // 按版本掌握分布（v1：…）

    const start = screen.getByRole("link", { name: /开始复习（3 题到期）/ });
    expect(start).toHaveAttribute("href", "/review/courses/cabc/sessions/review");
    const drill = screen.getByRole("link", { name: /错题重练（1 题）/ });
    expect(drill).toHaveAttribute("href", "/review/courses/cabc/sessions/wrong-answer");

    await user.click(start);
    expect(await screen.findByText("复习会话页")).toBeInTheDocument();
  });

  it("无到期无错题 → 两个入口禁用；摘要/掌握数据缺失时静默降级", async () => {
    vi.stubGlobal("fetch", makeBackend({ pending: 2, due: 0, mastered: 5, needsReview: 0, wrongAnswerOpen: 0 }, []));
    renderPage();

    expect(await screen.findByRole("button", { name: "开始复习" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "错题重练" })).toBeDisabled();
    expect(screen.queryByText(/按版本掌握分布/)).not.toBeInTheDocument();
  });

  it("摘要加载失败 → 错误面板 + 重试", async () => {
    vi.stubGlobal("fetch", makeBackend(null, null));
    renderPage();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
  });
});
