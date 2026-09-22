// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourseDetailPage } from "../../src/web/pages/CourseDetailPage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function renderPage(courseId: string) {
  return render(
    <MemoryRouter initialEntries={[`/learn/courses/${courseId}`]}>
      <Routes>
        <Route path="/learn/courses/:courseId" element={<CourseDetailPage />} />
        <Route path="/learn/courses/:courseId/versions/:blueprintId" element={<p>版本学习页</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("CourseDetailPage AI 课程分支（课程总览：版本清单入口）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("catalog 404 → 回退 AI 课程：标题 + 版本清单（含状态徽章与版本链接）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/courses/caifull123456789") return json({ code: "COURSE_NOT_FOUND" }, 404);
      if (url === "/api/courses/caifull123456789/versions") {
        return json({
          courseId: "caifull123456789",
          syllabusRevisionId: "syl-x",
          versions: [
            { blueprintId: "v1", title: "估值建模基础", hasSnapshot: true, completed: true },
            { blueprintId: "v2", title: "案例分析应用", hasSnapshot: true, completed: false },
            { blueprintId: "v3", title: "闭卷复述巩固", hasSnapshot: false, completed: false }
          ]
        });
      }
      if (url === "/api/authoring/courses/caifull123456789/syllabus") {
        return json({ title: "CFA Level II 估值与案例", current: null });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage("caifull123456789");

    expect(await screen.findByRole("heading", { name: "CFA Level II 估值与案例" })).toBeInTheDocument();
    expect(screen.getByText("共 3 个版本 · 已完成 1 个 · 已生成 2 个")).toBeInTheDocument();

    const v1 = screen.getByRole("link", { name: "估值建模基础" });
    expect(v1).toHaveAttribute("href", "/learn/courses/caifull123456789/versions/v1");
    // v1 已完成 → v2 解锁可点击；v3 前有未完成的 v2 → 锁定
    const v2 = screen.getByRole("link", { name: "案例分析应用" });
    expect(v2).toHaveAttribute("href", "/learn/courses/caifull123456789/versions/v2");
    expect(screen.queryByRole("link", { name: "闭卷复述巩固" })).not.toBeInTheDocument();
    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument();

    expect(screen.getByText("已完成")).toBeInTheDocument();
    expect(screen.getByText("已生成 · 可学习")).toBeInTheDocument();
  });

  it("catalog 与 AI 数据都不可得 → 受控错误", async () => {
    const fetchMock = vi.fn(async () => json({ code: "NOT_FOUND" }, 404));
    vi.stubGlobal("fetch", fetchMock);
    renderPage("cmissing00000001");
    expect(await screen.findByText(/课程不存在或不可读/)).toBeInTheDocument();
  });
});
