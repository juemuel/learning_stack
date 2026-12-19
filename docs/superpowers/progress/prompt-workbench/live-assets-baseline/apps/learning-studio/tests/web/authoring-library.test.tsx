// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/web/app/App.js";
import type { AuthoringCourseSummary } from "../../src/shared/api-contracts.js";
import type { AiCourseSummaryRow } from "../../src/shared/syllabus-contracts.js";

const ROWS: AuthoringCourseSummary[] = [
  { id: "legacy-course", title: "旧课程", kind: "legacy", legacy: { importWarningCount: 2 }, hasUnpublishedChanges: false },
  { id: "my-course", title: "示例课程", kind: "authored", draft: { draftRevision: 8, updatedAt: "2026-09-02T00:00:00.000Z" }, published: { revisionId: "rev-3", publishedAt: "2026-09-02T00:00:00.000Z" }, hasUnpublishedChanges: true }
];

const AI_ROWS: AiCourseSummaryRow[] = [
  { courseId: "c-ai1", title: "日语五十音入门", state: "draft", currentSyllabusRevisionId: null, draftRevision: 2, contractRevisionId: null, updatedAt: "2026-09-02T00:00:00.000Z" },
  { courseId: "c-ai2", title: "区块链导论", state: "activated", currentSyllabusRevisionId: "syl-xyz", draftRevision: null, contractRevisionId: null, updatedAt: "2026-09-02T01:00:00.000Z" }
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function fetchMockFor(options: { ai?: AiCourseSummaryRow[]; aiFail?: boolean; oldFail?: boolean } = {}): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/authoring/courses") {
      if (options.oldFail) return json({ code: "INTERNAL" }, 500);
      return json({ courses: ROWS });
    }
    if (url === "/api/authoring/syllabus/courses") {
      if (options.aiFail) return json({ code: "INTERNAL" }, 500);
      return json({ courses: options.ai ?? [] });
    }
    return json({ code: "NOT_FOUND" }, 404);
  });
}

async function openAuthoring(fetchMock: ReturnType<typeof vi.fn>): Promise<void> {
  vi.stubGlobal("fetch", fetchMock);
  render(<App />);
  await userEvent.setup().click(await screen.findByRole("link", { name: "制作" }));
}

describe("authoring course library（S-13：AI 课程 + 其他课程只读，W3–W6/W8）", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
    cleanup();
    vi.unstubAllGlobals();
  });

  it("W3+W4 AI 区数据行与空态互斥；旧行共存；旧制作入口全部不存在（W6）", async () => {
    await openAuthoring(fetchMockFor({ ai: AI_ROWS }));

    // AI 行：标题 + 状态文本（时间用稳定正则，不锁完整本地时间串）
    expect(await screen.findByText("日语五十音入门")).toBeInTheDocument();
    expect(screen.getByText(/草稿 · draftRevision 2/)).toBeInTheDocument();
    expect(screen.getByText("区块链导论")).toBeInTheDocument();
    expect(screen.getByText(/已激活 · 激活于/)).toBeInTheDocument();
    expect(screen.queryByText(/激活记录缺失/)).not.toBeInTheDocument();
    expect(screen.queryByText(/还没有 AI 课程/)).not.toBeInTheDocument();

    // 打开大纲链接指向审阅页
    const openLinks = screen.getAllByRole("link", { name: "打开大纲" });
    const hrefs = openLinks.map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/author/syllabus/c-ai1");
    expect(hrefs).toContain("/author/syllabus/c-ai2");

    // 旧行共存（只读）
    expect(screen.getByText("示例课程")).toBeInTheDocument();
    expect(screen.getByText(/已发布 rev-3 · 存在未发布草稿 draftRevision 8/)).toBeInTheDocument();
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();

    // W6 反例：行内操作链接完全不存在；旧入口不进普通 UI
    expect(screen.queryByRole("link", { name: "编辑地图" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "发布记录" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "新建课程" })).not.toBeInTheDocument();
    // 无假进度/统计
    expect(screen.queryByText(/连续|学习进度|统计/)).not.toBeInTheDocument();
  });

  it("W4 空态：引导文案出现且不报错，旧区不受影响", async () => {
    await openAuthoring(fetchMockFor());

    expect(await screen.findByText(/还没有 AI 课程/)).toBeInTheDocument();
    expect(screen.getByText("示例课程")).toBeInTheDocument();
  });

  it("Contract-only 课程显示可恢复状态，并返回课程设计页", async () => {
    await openAuthoring(fetchMockFor({
      ai: [{
        courseId: "c-contract-only",
        title: "待继续课程",
        state: "contract-draft",
        currentSyllabusRevisionId: null,
        draftRevision: 0,
        contractRevisionId: null,
        updatedAt: "2026-09-23T00:00:00.000Z"
      }]
    }));

    expect(await screen.findByText("待继续课程")).toBeInTheDocument();
    expect(screen.getByText(/课程设计草稿 · draftRevision 0/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "继续课程设计" })).toHaveAttribute("href", "/author/contract/c-contract-only");
  });

  it("W5 错误隔离：AI 区失败显示 alert + 重试，旧行照常", async () => {
    await openAuthoring(fetchMockFor({ aiFail: true }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("AI 课程加载失败");
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
    expect(await screen.findByText("示例课程")).toBeInTheDocument();
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();
  });

  it("W5 反向隔离：旧区失败显示错误，AI 区照常渲染", async () => {
    await openAuthoring(fetchMockFor({ oldFail: true, ai: AI_ROWS }));

    expect(await screen.findByText("日语五十音入门")).toBeInTheDocument();
    expect(screen.getByText(/草稿 · draftRevision 2/)).toBeInTheDocument();
    expect(screen.getByText(/已激活 · 激活于/)).toBeInTheDocument();
    expect(screen.getAllByRole("alert").length).toBeGreaterThanOrEqual(1); // 旧区错误态
  });

  it("W8 基线：两区 h2 标题；AI 区重试恢复数据", async () => {
    // 学习目录页（learn 工作区）也会调一次 syllabus 端点 → 失败必须落在「制作区」的那次：
    // 以 URL + 发起序号区分：仅第 2 次 syllabus 调用（authoring 页首载）失败
    let syllabusCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/authoring/courses") return json({ courses: ROWS });
      if (url === "/api/authoring/syllabus/courses") {
        syllabusCalls += 1;
        if (syllabusCalls === 2) return json({ code: "INTERNAL" }, 500);
        return json({ courses: AI_ROWS });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("link", { name: "制作" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "AI 课程" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /其他课程/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("日语五十音入门")).toBeInTheDocument();
    expect(screen.getByText(/草稿 · draftRevision 2/)).toBeInTheDocument();
  });
});
