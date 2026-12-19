// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreateCourseWizardPage } from "../../src/web/pages/CreateCourseWizardPage.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const SAVED_DRAFT: CourseDraft = {
  id: "my-course",
  title: "我的课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: null }] }],
  draftRevision: 1,
  createdByIdempotency: { key: "k", requestHash: "h" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("create course wizard", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("walks through the three steps and saves with an Idempotency-Key", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses" && init?.method === "POST") return json(SAVED_DRAFT, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/new"]}>
        <Routes>
          <Route path="/author/courses/new" element={<CreateCourseWizardPage />} />
        </Routes>
      </MemoryRouter>
    );

    // Step 1: basic info.
    expect(screen.getByRole("heading", { name: "新建课程" })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/标题/), "我的课程");
    await user.type(screen.getByLabelText(/slug/), "my-course");
    await user.type(screen.getByLabelText(/语言/), "zh-CN");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    // Step 2: modules and lessons.
    expect(screen.getByRole("heading", { name: "模块与章节" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.type(screen.getByLabelText(/模块 1 标题/), "模块一");
    await user.click(screen.getByRole("button", { name: /模块一.*添加章节/ }));
    await user.type(screen.getByLabelText(/章节 1 标题/), "第一课");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    // Step 3: summary + save.
    expect(screen.getByRole("heading", { name: "确认与保存" })).toBeInTheDocument();
    expect(screen.getByText(/模块一 · 1 个章节/)).toBeInTheDocument();
    expect(screen.getByText("第一课")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /保存草稿/ }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const createCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses");
    expect(createCall).toBeTruthy();
    const headers = (createCall?.[1] as RequestInit)?.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBeTruthy();
    const body = JSON.parse((createCall?.[1] as RequestInit)?.body as string);
    expect(body).toMatchObject({ id: "my-course", title: "我的课程", modules: [{ title: "模块一" }] });
  });

  it("regression: module ids stay unique after delete-then-add", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses" && init?.method === "POST") return json(SAVED_DRAFT, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/new"]}>
        <Routes>
          <Route path="/author/courses/new" element={<CreateCourseWizardPage />} />
        </Routes>
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/标题/), "我的课程");
    await user.type(screen.getByLabelText(/slug/), "my-course");
    await user.type(screen.getByLabelText(/语言/), "zh-CN");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    // m1, m2, then delete m1, then add again. Buggy code recomputes seq from
    // the surviving array length and regenerates id m2 (duplicate).
    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.type(screen.getByLabelText(/模块 1 标题/), "模块一");
    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.type(screen.getByLabelText(/模块 2 标题/), "模块二");
    await user.click(screen.getAllByRole("button", { name: "删除模块" })[0]);
    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.type(screen.getByLabelText(/模块 2 标题/), "模块三");

    // Step 2 requires every module to have at least one titled lesson before the
    // 下一步 button enables, so give both surviving modules one lesson. The two
    // 章节 inputs share an identical label, so scope the typing to each module's
    // own fieldset.
    await user.click(screen.getByRole("button", { name: "模块二 添加章节" }));
    await user.type(within(screen.getByRole("group", { name: "模块 1" })).getByLabelText(/章节 1 标题/), "第二课");
    await user.click(screen.getByRole("button", { name: "模块三 添加章节" }));
    await user.type(within(screen.getByRole("group", { name: "模块 2" })).getByLabelText(/章节 1 标题/), "第三课");

    await user.click(screen.getByRole("button", { name: /下一步/ }));
    await user.click(screen.getByRole("button", { name: /保存草稿/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const createCall = fetchMock.mock.calls.find(([url]) => url === "/api/authoring/courses");
    const body = JSON.parse((createCall?.[1] as RequestInit)?.body as string);
    const ids = body.modules.map((m: { id: string }) => m.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2); // no duplicate; the fresh module is NOT m2 again
  });

  it("regression: lesson ids stay unique within a module after delete-then-add", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses" && init?.method === "POST") return json(SAVED_DRAFT, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/new"]}>
        <Routes>
          <Route path="/author/courses/new" element={<CreateCourseWizardPage />} />
        </Routes>
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/标题/), "我的课程");
    await user.type(screen.getByLabelText(/slug/), "my-course");
    await user.type(screen.getByLabelText(/语言/), "zh-CN");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.type(screen.getByLabelText(/模块 1 标题/), "模块一");
    // lessons l1, l2, delete l1, re-add. Buggy code regenerates id m1--l2.
    await user.click(screen.getByRole("button", { name: /模块一.*添加章节/ }));
    await user.type(screen.getByLabelText(/章节 1 标题/), "第一课");
    await user.click(screen.getByRole("button", { name: /模块一.*添加章节/ }));
    await user.type(screen.getByLabelText(/章节 2 标题/), "第二课");
    await user.click(screen.getAllByRole("button", { name: "删除" })[0]);
    await user.click(screen.getByRole("button", { name: /模块一.*添加章节/ }));
    await user.type(screen.getByLabelText(/章节 2 标题/), "第三课");

    await user.click(screen.getByRole("button", { name: /下一步/ }));
    await user.click(screen.getByRole("button", { name: /保存草稿/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const createCall = fetchMock.mock.calls.find(([url]) => url === "/api/authoring/courses");
    const body = JSON.parse((createCall?.[1] as RequestInit)?.body as string);
    const lessons = body.modules[0].lessons as Array<{ id: string }>;
    expect(lessons).toHaveLength(2);
    const ids = lessons.map((lesson) => lesson.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("shows a readable message and returns to a focused slug when the id is taken", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses" && init?.method === "POST") {
        return json({ code: "COURSE_ID_TAKEN", message: "course id already exists" }, 409);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/new"]}>
        <Routes>
          <Route path="/author/courses/new" element={<CreateCourseWizardPage />} />
        </Routes>
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/标题/), "我的课程");
    await user.type(screen.getByLabelText(/slug/), "my-course");
    await user.type(screen.getByLabelText(/语言/), "zh-CN");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.type(screen.getByLabelText(/模块 1 标题/), "模块一");
    await user.click(screen.getByRole("button", { name: /模块一.*添加章节/ }));
    await user.type(screen.getByLabelText(/章节 1 标题/), "第一课");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    await user.click(screen.getByRole("button", { name: /保存草稿/ }));
    expect(await screen.findByText(/课程 ID 已被占用/)).toBeInTheDocument();
    expect(screen.queryByText(/请求失败/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "返回修改 ID" }));
    expect(screen.getByLabelText(/slug/)).toHaveFocus();
    expect(screen.getByLabelText(/标题/)).toHaveValue("我的课程");
    expect(screen.getByLabelText(/slug/)).toHaveValue("my-course");

    // Content preserved: step 2 still holds the module + lesson after going forward again.
    await user.click(screen.getByRole("button", { name: /下一步/ }));
    expect(screen.getByLabelText(/模块 1 标题/)).toHaveValue("模块一");
    expect(screen.getByLabelText(/章节 1 标题/)).toHaveValue("第一课");
  });
});
