// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
    // 默认只看已完成（2026-10-12）：v1 留在记录列表；当前可学的 v2 由「继续学习」卡承接；
    // 锁定的 v3 整行隐藏。
    const v2 = screen.getByRole("link", { name: /案例分析应用/ });
    expect(v2).toHaveAttribute("href", "/learn/courses/caifull123456789/versions/v2");
    expect(screen.getByText("继续学习")).toBeInTheDocument();
    expect(screen.queryByText("完成 v2 后解锁")).not.toBeInTheDocument();
    expect(screen.getAllByText("已完成").length).toBeGreaterThan(0);
    expect(screen.getByText("已生成 · 可学习")).toBeInTheDocument();

    // 切到「全部」：v3 锁定行出现，且参照紧邻前序 v2（链式逐级，不指向第一个未完成）
    fireEvent.click(screen.getByRole("button", { name: "全部" }));
    expect(await screen.findByText("完成 v2 后解锁")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "闭卷复述巩固" })).not.toBeInTheDocument();
  });

  it("catalog 与 AI 数据都不可得 → 受控错误", async () => {
    const fetchMock = vi.fn(async () => json({ code: "NOT_FOUND" }, 404));
    vi.stubGlobal("fetch", fetchMock);
    renderPage("cmissing00000001");
    expect(await screen.findByText(/课程不存在或不可读/)).toBeInTheDocument();
  });
});

describe("解锁标签链式参照（2026-09-24 用户报障修复）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("全部未完成时：v2←v1、v3←v2、v4←v3（逐级，不全部指向 v1）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/courses/chain1234567890") return json({ code: "COURSE_NOT_FOUND" }, 404);
      if (url === "/api/courses/chain1234567890/versions") {
        return json({
          courseId: "chain1234567890",
          syllabusRevisionId: "syl-x",
          versions: [
            { blueprintId: "v1", title: "伦理", hasSnapshot: true, completed: false },
            { blueprintId: "v2", title: "定量", hasSnapshot: false, completed: false },
            { blueprintId: "v3", title: "经济", hasSnapshot: false, completed: false },
            { blueprintId: "v4", title: "财报", hasSnapshot: false, completed: false }
          ]
        });
      }
      if (url === "/api/authoring/courses/chain1234567890/syllabus") {
        return json({ title: "链式解锁演示", current: null });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter initialEntries={["/learn/courses/chain1234567890"]}>
        <Routes>
          <Route path="/learn/courses/:courseId" element={<CourseDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("完成 v1 后解锁")).toBeInTheDocument(); // v2
    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument(); // v3
    expect(screen.getByText("完成 v3 后解锁")).toBeInTheDocument(); // v4
    expect(screen.getAllByText("完成 v1 后解锁")).toHaveLength(1); // 只有 v2 指向 v1
  });
});
