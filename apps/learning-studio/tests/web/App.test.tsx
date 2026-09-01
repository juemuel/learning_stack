// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/web/app/App.js";
import type { CatalogSnapshot } from "../../src/shared/api-contracts.js";

const JLPT_COURSE = {
  id: "languages--japanese--jlpt-n5",
  title: "JLPT N5 日语渐进式学习课程",
  sourcePath: "languages/japanese/jlpt-n5",
  status: "in-progress" as const,
  currentVersion: "v1",
  legacyAssets: [{ id: "progress-1", kind: "progress" as const, label: "JLPT N5 · 学习进度" }],
  versions: [
    {
      id: "v1",
      title: "课程导学与学习方法",
      status: "reviewing" as const,
      legacyAssets: [
        { id: "asset-1", kind: "lesson" as const, label: "JLPT N5 V1 学习记录", versionId: "v1" },
        { id: "asset-2", kind: "summary" as const, label: "JLPT N5 V1 总结", versionId: "v1" }
      ]
    },
    {
      id: "v2",
      title: "平假名基础",
      status: "not-started" as const,
      legacyAssets: []
    }
  ],
  warningCount: 2
};

const BITCOIN_COURSE = {
  id: "bitcoin--v1_core_chain",
  title: "从零实现一个渐进式区块链",
  sourcePath: "bitcoin/v1_core_chain",
  status: "not-started" as const,
  currentVersion: "v1",
  legacyAssets: [],
  versions: [],
  warningCount: 1
};

const IMPORT_WARNINGS: CatalogSnapshot["warnings"] = [
  {
    code: "MISSING_LEGACY_FILE" as const,
    courseId: "languages--japanese--jlpt-n5",
    path: "docs/v2_learn.html",
    message: "Legacy asset \"docs/v2_learn.html\" referenced by course-state.json was not found."
  },
  {
    code: "MISSING_LEGACY_FILE" as const,
    courseId: "languages--japanese--jlpt-n5",
    path: "docs/v2_summary.html",
    message: "Legacy asset \"docs/v2_summary.html\" referenced by course-state.json was not found."
  },
  {
    code: "UNKNOWN_STATUS" as const,
    courseId: "bitcoin--v1_core_chain",
    path: "bitcoin/v1_core_chain",
    message: "Unknown course status \"version-ready\" in course-state.json; normalized to \"not-started\"."
  }
];

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
}

type FetchMock = ReturnType<typeof vi.fn>;

function createFetchMock(options: { failCourses?: boolean } = {}): FetchMock {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? "GET";

    if (url === "/api/courses" && method === "GET") {
      if (options.failCourses) throw new TypeError("Failed to fetch");
      return jsonResponse({
        courses: [JLPT_COURSE, BITCOIN_COURSE],
        scannedAt: "2026-09-02T00:00:00.000Z"
      });
    }

    if (url === `/api/courses/${JLPT_COURSE.id}` && method === "GET") {
      return jsonResponse({
        course: JLPT_COURSE,
        warnings: IMPORT_WARNINGS.filter((warning) => warning.courseId === JLPT_COURSE.id)
      });
    }

    if (url === "/api/authoring/imports" && method === "POST") {
      return jsonResponse({
        dryRun: true,
        courses: [JLPT_COURSE, BITCOIN_COURSE],
        warnings: IMPORT_WARNINGS
      });
    }

    return new Response(JSON.stringify({ code: "NOT_FOUND" }), { status: 404 });
  });
}

afterEach(() => {
  // jsdom's URL persists across tests in this file; reset so each test starts at "/".
  window.history.replaceState({}, "", "/");
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderApp(fetchMock: FetchMock = createFetchMock()) {
  vi.stubGlobal("fetch", fetchMock);
  render(<App />);
  return userEvent.setup();
}

describe("Learning Studio workspace shell", () => {
  it("defaults to the 学习 workspace and lists courses without technical paths", async () => {
    await renderApp();

    await waitFor(() => {
      expect(screen.getByText("JLPT N5 日语渐进式学习课程")).toBeInTheDocument();
    });

    const learnSwitch = screen.getByRole("link", { name: "学习" });
    expect(learnSwitch).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "制作" })).not.toHaveAttribute("aria-current");

    expect(screen.getByText("从零实现一个渐进式区块链")).toBeInTheDocument();
    expect(screen.getByText("学习中")).toBeInTheDocument();
    expect(screen.getByText("未开始")).toBeInTheDocument();

    // Import diagnostics and source paths belong to the authoring workspace only.
    expect(screen.queryByText(/languages\/japanese\/jlpt-n5/)).not.toBeInTheDocument();
    expect(screen.queryByText(/条导入提醒/)).not.toBeInTheDocument();
  });

  it("prioritizes learnable content on the course detail page", async () => {
    const user = await renderApp();

    await user.click(await screen.findByText("JLPT N5 日语渐进式学习课程"));

    // Learnable versions appear above everything else.
    expect(await screen.findByRole("heading", { name: "可学习内容" })).toBeInTheDocument();
    expect(screen.getByText("课程导学与学习方法")).toBeInTheDocument();
    expect(screen.getAllByText("待复习").length).toBeGreaterThan(0);

    // Import diagnostics are reduced to one compact notice linking to the authoring workspace.
    expect(screen.getByText("导入时发现 2 项待处理问题")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "在制作工作区查看" })).toHaveAttribute("href", "/author/courses");
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();
    expect(screen.queryByText(/docs\/v2_summary\.html/)).not.toBeInTheDocument();
    expect(screen.queryByText(/MISSING_LEGACY_FILE/)).not.toBeInTheDocument();

    // Versions without generated HTML are collapsed into a single line until expanded.
    expect(screen.queryByText("平假名基础")).not.toBeInTheDocument();
    const pendingToggle = screen.getByRole("button", { name: "另有 1 个版本尚未生成课程页面" });
    await user.click(pendingToggle);
    expect(screen.getByText("平假名基础")).toBeInTheDocument();
  });

  it("opens a legacy lesson inside a sandboxed iframe", async () => {
    const user = await renderApp();

    await user.click(await screen.findByText("JLPT N5 日语渐进式学习课程"));
    await user.click(await screen.findByRole("link", { name: "打开旧版学习页：JLPT N5 V1 学习记录" }));

    const frame = await screen.findByTitle("JLPT N5 V1 学习记录");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame).toHaveAttribute("src", "/api/courses/languages--japanese--jlpt-n5/legacy/asset-1");
    expect(screen.getByText(/沙箱/)).toBeInTheDocument();
  });

  it("switches to the 制作 workspace with a grouped dry-run import report", async () => {
    const fetchMock = createFetchMock();
    const user = await renderApp(fetchMock);

    await user.click(screen.getByRole("link", { name: "制作" }));

    expect(screen.getByRole("heading", { name: "课程库" })).toBeInTheDocument();
    const scanButton = screen.getByRole("button", { name: "执行导入扫描（只读预演）" });
    expect(scanButton).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /继续学习/ })).not.toBeInTheDocument();

    await user.click(scanButton);

    // Summary line with totals, no raw warnings rendered by default.
    await waitFor(() => {
      expect(screen.getByText(/共发现 2 门课程/)).toBeInTheDocument();
    });
    expect(screen.getByText(/3 条提醒/)).toBeInTheDocument();
    expect(screen.getByText(/0 个错误/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/authoring/imports",
      expect.objectContaining({ method: "POST" })
    );
    expect(screen.queryByText(/version-ready/)).not.toBeInTheDocument();
    expect(screen.queryByText(/was not found/)).not.toBeInTheDocument();

    // Course groups are collapsed; opening one shows Chinese aggregates per problem type.
    await user.click(screen.getByRole("button", { name: /JLPT N5 日语渐进式学习课程/ }));
    expect(screen.getByText("缺少旧版页面 × 2")).toBeInTheDocument();

    // Technical details stay hidden until explicitly expanded.
    expect(screen.queryByText(/docs\/v2_summary\.html/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "技术详情" }));
    expect(screen.getAllByText(/was not found/).length).toBeGreaterThan(0);

    // A second course group aggregates its own problem type.
    await user.click(screen.getByRole("button", { name: /从零实现一个渐进式区块链/ }));
    expect(screen.getByText("未知学习状态 × 1")).toBeInTheDocument();
  });

  it("shows a retry action on API failure instead of an empty success state", async () => {
    const fetchMock = createFetchMock({ failCourses: true });
    const user = await renderApp(fetchMock);

    expect(await screen.findByText(/无法加载课程/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
    expect(screen.queryByText("JLPT N5 日语渐进式学习课程")).not.toBeInTheDocument();

    fetchMock.mockImplementation(createFetchMock());
    await user.click(screen.getByRole("button", { name: "重试" }));

    await waitFor(() => {
      expect(screen.getByText("JLPT N5 日语渐进式学习课程")).toBeInTheDocument();
    });
  });
});
