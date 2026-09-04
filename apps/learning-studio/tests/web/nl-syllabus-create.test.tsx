// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NlSyllabusCreatePage } from "../../src/web/pages/NlSyllabusCreatePage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const GENERATED = { courseId: "c-a1b2c3", draft: { title: "日语五十音入门", description: "围绕…", draftRevision: 0 } };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/author/syllabus/new"]}>
      <Routes>
        <Route path="/author/syllabus/new" element={<NlSyllabusCreatePage />} />
      </Routes>
    </MemoryRouter>
  );
}

function generateCall(fetchMock: ReturnType<typeof vi.fn>) {
  const call = fetchMock.mock.calls.find(([url]) => url === "/api/authoring/syllabus/generate");
  expect(call).toBeTruthy();
  return {
    headers: (call![1] as RequestInit)?.headers as Record<string, string>,
    body: JSON.parse((call![1] as RequestInit)?.body as string)
  };
}

describe("NL 大纲创建页", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("生成成功：显示完成摘要，请求携带 Idempotency-Key 与 userBrief", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") return json(GENERATED, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByRole("heading", { name: "用 AI 创建大纲" })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音和自我介绍");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();
    expect(screen.getByText("日语五十音入门")).toBeInTheDocument();
    expect(screen.getByText("c-a1b2c3")).toBeInTheDocument();

    const { headers, body } = generateCall(fetchMock);
    expect(headers["Idempotency-Key"]).toBeTruthy();
    expect(body.userBrief).toContain("日语五十音");
  });

  it("网络失败可重试且复用同一 Idempotency-Key（描述未变）", async () => {
    let first = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        if (first) {
          first = false;
          return json({ code: "INTERNAL" }, 500);
        }
        return json(GENERATED, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/请求失败/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();

    const { headers: firstHeaders } = generateCall(fetchMock);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/authoring/syllabus/generate")).toHaveLength(2);
    const lastHeaders = (fetchMock.mock.calls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(lastHeaders["Idempotency-Key"]).toBe(firstHeaders["Idempotency-Key"]);
  });

  it("IDEMPOTENCY_KEY_REUSED 显示可读文案，修改描述后使用新 key 成功", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        calls += 1;
        if (calls === 1) return json({ code: "IDEMPOTENCY_KEY_REUSED" }, 409);
        return json({ ...GENERATED, courseId: "c-xyz" }, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/已经提交过/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/你的学习目标/), "，还想学自我介绍");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));
    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();

    const key1 = (fetchMock.mock.calls[0][1] as RequestInit)?.headers as Record<string, string>;
    const key2 = (fetchMock.mock.calls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).not.toBe(key1["Idempotency-Key"]);
  });

  it("AI_UNAVAILABLE（未配置/网关失败）显示受控文案，可重试且同描述复用同一 key（v2）", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        calls += 1;
        if (calls === 1) return json({ code: "AI_UNAVAILABLE", message: "未配置 AI provider" }, 503);
        return json(GENERATED, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/AI 服务暂时不可用/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();

    const generateCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/authoring/syllabus/generate");
    const key1 = (generateCalls[0][1] as RequestInit)?.headers as Record<string, string>;
    const key2 = (generateCalls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).toBe(key1["Idempotency-Key"]);
  });
});
