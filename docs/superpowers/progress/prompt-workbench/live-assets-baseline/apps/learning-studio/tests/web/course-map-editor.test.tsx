// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourseMapEditorPage } from "../../src/web/pages/CourseMapEditorPage.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const DRAFT: CourseDraft = {
  id: "my-course",
  title: "我的课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: null }] }],
  draftRevision: 3,
  createdByIdempotency: { key: "k", requestHash: "h" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("course map editor", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("loads the draft, edits a lesson title, and saves", async () => {
    let current = DRAFT;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) {
        return json({ draft: current });
      }
      if (url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { draftRevision: number };
        if (body.draftRevision !== current.draftRevision) return json({ code: "DRAFT_STALE" }, 409);
        current = { ...current, draftRevision: current.draftRevision + 1, modules: (JSON.parse(String(init.body)) as { modules: CourseDraft["modules"] }).modules };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "课程地图 · 我的课程" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("模块一")).toBeInTheDocument();

    const titleInput = screen.getByLabelText(/模块 1 章节 1 标题/) as HTMLInputElement;
    await user.clear(titleInput);
    await user.type(titleInput, "改后的章节");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByText(/已保存/)).toBeInTheDocument();
    });
    const putCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT");
    expect(putCall).toBeTruthy();
    const saved = JSON.parse(String(putCall?.[1]?.body)) as { modules: CourseDraft["modules"] };
    expect(saved.modules[0].lessons[0].title).toBe("改后的章节");
  });

  it("keeps module ids unique after delete-then-add", async () => {
    const draft: CourseDraft = {
      ...DRAFT,
      modules: [
        { id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: null }] },
        { id: "m2", title: "模块二", lessons: [{ id: "m2--l1", title: "第二课", goal: "", content: null }] }
      ]
    };
    let current = draft;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) return json({ draft: current });
      if (url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT") {
        current = { ...current, draftRevision: current.draftRevision + 1, modules: (JSON.parse(String(init.body)) as { modules: CourseDraft["modules"] }).modules };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { name: "课程地图 · 我的课程" });

    // Delete the first module (m1), then add a new module. The surviving module
    // is m2, so the added module must NOT be a duplicate m2 — it must be m3.
    const moduleDeletes = screen.getAllByRole("button", { name: "删除模块" });
    await user.click(moduleDeletes[0]);
    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    const putCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT");
    expect(putCall).toBeTruthy();
    const saved = JSON.parse(String(putCall?.[1]?.body)) as { modules: Array<{ id: string }> };
    expect(saved.modules.map((m) => m.id)).toEqual(["m2", "m3"]);
    expect(new Set(saved.modules.map((m) => m.id)).size).toBe(saved.modules.length);
  });

  it("keeps lesson ids unique within a module after delete-then-add", async () => {
    const draft: CourseDraft = {
      ...DRAFT,
      modules: [
        {
          id: "m1",
          title: "模块一",
          lessons: [
            { id: "m1--l1", title: "第一课", goal: "", content: null },
            { id: "m1--l2", title: "第二课", goal: "", content: null }
          ]
        }
      ]
    };
    let current = draft;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) return json({ draft: current });
      if (url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT") {
        current = { ...current, draftRevision: current.draftRevision + 1, modules: (JSON.parse(String(init.body)) as { modules: CourseDraft["modules"] }).modules };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { name: "课程地图 · 我的课程" });

    // Delete the first lesson (m1--l1), then add a lesson. The surviving lesson
    // is m1--l2, so the added lesson must NOT be a duplicate m1--l2 — it must be m1--l3.
    const lessonDeletes = screen.getAllByRole("button", { name: "删除" });
    await user.click(lessonDeletes[0]);
    await user.click(screen.getByRole("button", { name: "添加章节" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    const putCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT");
    expect(putCall).toBeTruthy();
    const saved = JSON.parse(String(putCall?.[1]?.body)) as { modules: Array<{ id: string; lessons: Array<{ id: string }> }> };
    expect(saved.modules[0].lessons.map((lesson) => lesson.id)).toEqual(["m1--l2", "m1--l3"]);
    expect(new Set(saved.modules[0].lessons.map((lesson) => lesson.id)).size).toBe(saved.modules[0].lessons.length);
  });

  it("reorders modules with 上移/下移 and persists the order on save", async () => {
    const draft: CourseDraft = {
      ...DRAFT,
      modules: [
        { id: "m1", title: "甲", lessons: [{ id: "m1--l1", title: "一", goal: "", content: null }] },
        { id: "m2", title: "乙", lessons: [{ id: "m2--l1", title: "二", goal: "", content: null }] },
        { id: "m3", title: "丙", lessons: [{ id: "m3--l1", title: "三", goal: "", content: null }] }
      ]
    };
    let current = draft;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) return json({ draft: current });
      if (url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT") {
        current = { ...current, draftRevision: current.draftRevision + 1, modules: (JSON.parse(String(init.body)) as { modules: CourseDraft["modules"] }).modules };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { name: "课程地图 · 我的课程" });

    expect(screen.getByRole("button", { name: "模块 1 上移" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "模块 3 下移" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "模块 1 下移" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(screen.getByText(/已保存/)).toBeInTheDocument());
    const putCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT");
    expect(putCall).toBeTruthy();
    const saved = JSON.parse(String(putCall?.[1]?.body)) as { modules: Array<{ id: string }> };
    expect(saved.modules.map((m) => m.id)).toEqual(["m2", "m1", "m3"]);

    // The editor reflects the persisted order (same code path a reload uses).
    expect(screen.getByLabelText("模块 1 标题")).toHaveValue("乙");
    expect(screen.getByLabelText("模块 2 标题")).toHaveValue("甲");
  });

  it("reorders lessons within a module and persists the order on save", async () => {
    const draft: CourseDraft = {
      ...DRAFT,
      modules: [
        {
          id: "m1",
          title: "模块一",
          lessons: [
            { id: "m1--l1", title: "第一课", goal: "", content: null },
            { id: "m1--l2", title: "第二课", goal: "", content: null },
            { id: "m1--l3", title: "第三课", goal: "", content: null }
          ]
        }
      ]
    };
    let current = draft;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) return json({ draft: current });
      if (url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT") {
        current = { ...current, draftRevision: current.draftRevision + 1, modules: (JSON.parse(String(init.body)) as { modules: CourseDraft["modules"] }).modules };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { name: "课程地图 · 我的课程" });

    expect(screen.getByRole("button", { name: "模块 1 章节 1 上移" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "模块 1 章节 3 下移" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "模块 1 章节 1 下移" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(screen.getByText(/已保存/)).toBeInTheDocument());
    const putCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT");
    expect(putCall).toBeTruthy();
    const saved = JSON.parse(String(putCall?.[1]?.body)) as { modules: Array<{ id: string; lessons: Array<{ id: string }> }> };
    expect(saved.modules[0].lessons.map((lesson) => lesson.id)).toEqual(["m1--l2", "m1--l1", "m1--l3"]);

    expect(screen.getByLabelText("模块 1 章节 1 标题")).toHaveValue("第二课");
    expect(screen.getByLabelText("模块 1 章节 2 标题")).toHaveValue("第一课");
  });

  it("surfaces a stale save when the draft changed server-side", async () => {
    let current = DRAFT;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) return json({ draft: current });
      if (url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { draftRevision: number };
        if (body.draftRevision !== current.draftRevision) return json({ code: "DRAFT_STALE" }, 409);
        current = { ...current, draftRevision: current.draftRevision + 1 };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { name: "课程地图 · 我的课程" });

    const titleInput = screen.getByLabelText(/模块 1 章节 1 标题/) as HTMLInputElement;
    await user.clear(titleInput);
    await user.type(titleInput, "并发修改");
    // Another editor advances the draft between our load and our save.
    current = { ...current, draftRevision: current.draftRevision + 1 };

    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByText(/他人已修改此草稿/)).toBeInTheDocument();
    const putCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT");
    expect(putCall).toBeTruthy();

    // 放弃本地修改并重新加载 must re-fetch and discard the local stale edits.
    await user.click(screen.getByRole("button", { name: "放弃本地修改并重新加载" }));
    expect(await screen.findByDisplayValue("第一课")).toBeInTheDocument();
  });
});
