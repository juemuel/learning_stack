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
    expect(v1).toHaveAttribute("href", "/learn/courses/caifull123456789/versions/v1/details");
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
    expect(screen.getByRole("button", {name:"全部"})).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("继续学习")).not.toBeInTheDocument();
    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument(); // v3
    expect(screen.getByText("完成 v3 后解锁")).toBeInTheDocument(); // v4
    expect(screen.getAllByText("完成 v1 后解锁")).toHaveLength(1); // 只有 v2 指向 v1
  });
});

const importedLegacy = { id: "cfa--level-1", title: "CFA Level I", sourcePath: "cfa/level-1", status: "in-progress", currentVersion: "v2", legacyAssets: [], warningCount: 0, versions: [{ id: "v1", title: "Ethics", status: "mastered", legacyAssets: [{ id: "v1-learn", kind: "lesson", label: "v1 HTML" }] }] };
function importedFetch(statusFailure: false | number = false, noSyllabus = false, runtimeMode = "adaptive-activity") {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/courses/cfa--level-1") return json({ course: importedLegacy, warnings: [] });
    if (url.endsWith("/syllabus")) return noSyllabus ? json({ code: "NOT_FOUND" }, 404) : json({ title: "Imported CFA", current: { runtimeMode, content: { versionBlueprints: [] } } });
    if (url.endsWith("/versions")) return statusFailure ? json({ code: "UNAVAILABLE" }, statusFailure) : json({ versions: [
      { blueprintId: "v1", title: "Ethics", completed: true, hasSnapshot: false },
      { blueprintId: "v2", title: "Quantitative Methods", completed: false, hasSnapshot: false },
      ...["v3", "v4", "v5", "v6", "v7", "v8", "v9", "v10"].map(id => ({ blueprintId: id, title: id + " topic", completed: false, hasSnapshot: false }))
    ] });
    return json({ code: "NOT_FOUND" }, 404);
  });
}
describe("imported course integrated version overview", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  it("uses full route and preserves legacy access without missing completed AI links", async () => {
    vi.stubGlobal("fetch", importedFetch()); renderPage("cfa--level-1");
    expect(await screen.findByRole("heading", { name: "版本路线" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("CFA Level I");
    expect(screen.getByText(/共 10 个版本 · 已完成 1 个/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Quantitative Methods/ })).toHaveAttribute("href", "/learn/courses/cfa--level-1/versions/v2");
    expect(screen.queryByRole("link", { name: "v3 topic" })).not.toBeInTheDocument();
    expect(screen.queryByText("完成 v2 后解锁")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "全部" }));
    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /打开旧版学习页/ })).toHaveAttribute("href", "/learn/courses/cfa--level-1/legacy/v1-learn");
    expect(screen.getByRole("link", { name: "Ethics" })).toHaveAttribute("href", "/learn/courses/cfa--level-1/versions/v1/details");
  });
  it.each([
    ["adaptive-activity", /逐 Activity 学习/],
    ["version-snapshot", /内容在解锁前由系统预生成/]
  ])("explains the actual %s generation workflow", async (mode, description) => {
    vi.stubGlobal("fetch", importedFetch(false, false, mode)); renderPage("cfa--level-1");
    expect(await screen.findByText(description)).toBeInTheDocument();
  });
  it("preserves legacy detail without a syllabus", async () => {
    vi.stubGlobal("fetch", importedFetch(false, true)); renderPage("cfa--level-1");
    expect(await screen.findByRole("link", { name: /打开旧版学习页/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "版本路线" })).not.toBeInTheDocument();
  });
  it.each([503, 404])("reports status failure %i instead of silently reverting to legacy", async (status) => {
    vi.stubGlobal("fetch", importedFetch(status)); renderPage("cfa--level-1");
    expect(await screen.findByRole("alert")).toHaveTextContent(/版本状态/);
    expect(screen.queryByRole("heading", { name: "可学习内容" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /打开旧版学习页/ })).toHaveAttribute("href", "/learn/courses/cfa--level-1/legacy/v1-learn");
    expect(screen.queryByText("已完成")).not.toBeInTheDocument();
  });
});

describe("继续学习与记录筛选边界", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  it("继续学习只指向首个未完成版本，不跳过未ready版本追逐后续已生成内容", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url=String(input);
      if(url.endsWith("/syllabus")) return json({title:"依序学习",current:null});
      if(url.endsWith("/versions")) return json({versions:[
        {blueprintId:"v1",title:"已完成基础",completed:true,hasSnapshot:true},
        {blueprintId:"v2",title:"等待生成的当前版本",completed:false,hasSnapshot:false,ready:false,generationStatus:"running"},
        {blueprintId:"v3",title:"已预生成但仍锁定",completed:false,hasSnapshot:true,ready:true}
      ]});
      return json({code:"NOT_FOUND"},404);
    }));
    renderPage("continue-order");
    const continuation=await screen.findByRole("link",{name:/等待生成的当前版本/});
    expect(continuation).toHaveAttribute("href","/learn/courses/continue-order/versions/v2");
    expect(screen.queryByRole("link",{name:/已预生成但仍锁定/})).not.toBeInTheDocument();
    expect(screen.getByRole("link",{name:"已完成基础"})).toHaveAttribute("href","/learn/courses/continue-order/versions/v1/details");
    fireEvent.click(screen.getByRole("button",{name:"全部"}));
    expect(screen.queryByText("继续学习")).not.toBeInTheDocument();
    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument();
    expect(screen.queryByRole("link",{name:/已预生成但仍锁定/})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"已完成"}));
    expect(screen.getByText("继续学习")).toBeInTheDocument();
  });
});
