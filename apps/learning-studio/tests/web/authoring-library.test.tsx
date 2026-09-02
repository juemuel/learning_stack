// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/web/app/App.js";
import type { AuthoringCourseSummary } from "../../src/shared/api-contracts.js";

const ROWS: AuthoringCourseSummary[] = [
  { id: "legacy-course", title: "旧课程", kind: "legacy", legacy: { importWarningCount: 2 }, hasUnpublishedChanges: false },
  { id: "my-course", title: "示例课程", kind: "authored", draft: { draftRevision: 8, updatedAt: "2026-09-02T00:00:00.000Z" }, published: { revisionId: "rev-3", publishedAt: "2026-09-02T00:00:00.000Z" }, hasUnpublishedChanges: true }
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("authoring course library", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the merged library with one row per course and a 新建课程 button", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/authoring/courses") return json({ courses: ROWS });
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    await userEvent.setup().click(await screen.findByRole("link", { name: "制作" }));

    await waitFor(() => {
      expect(screen.getByText("示例课程")).toBeInTheDocument();
    });
    expect(screen.getByText(/已发布 rev-3 · 存在未发布草稿 draftRevision 8/)).toBeInTheDocument();
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "新建课程" })).toHaveAttribute("href", "/author/courses/new");
    // No fake progress or stats in the authoring library.
    expect(screen.queryByText(/连续|学习进度|统计/)).not.toBeInTheDocument();
  });
});
