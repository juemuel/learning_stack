// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NlSyllabusCreatePage } from "../../src/web/pages/NlSyllabusCreatePage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const GENERATED = { courseId: "c-a1b2c3", contractDraft: { status: "draft", courseId: "c-a1b2c3", draftRevision: 0 } };

/** 占位课程设计页：Task 6 起成功 = 导航到 Contract 审阅页。 */
function ContractProbe() {
  const { courseId } = useParams();
  return <p>课程设计页：{courseId}</p>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/author/syllabus/new"]}>
      <Routes>
        <Route path="/author/syllabus/new" element={<NlSyllabusCreatePage />} />
        <Route path="/author/contract/:courseId" element={<ContractProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

function generateCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([url, init]) => url === "/api/authoring/contract/generate" && init?.method === "POST");
}

function headersOf(call: unknown[]): Record<string, string> {
  return (call[1] as RequestInit).headers as Record<string, string>;
}

describe("NL 大纲创建页（S-12：成功跳转审阅页；失败路径与 S-10 一致）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("V6 生成成功：跳转到 /author/syllabus/:courseId，请求带 Idempotency-Key", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/contract/generate" && init?.method === "POST") return json(GENERATED, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音和自我介绍");
    await user.click(screen.getByRole("button", { name: "创建课程设计" }));

    expect(await screen.findByText("课程设计页：c-a1b2c3")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "用 AI 创建大纲" })).not.toBeInTheDocument();
    const calls = generateCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(headersOf(calls[0])["Idempotency-Key"]).toBeTruthy();
  });

  it("网络失败可重试且复用同一 Idempotency-Key（描述未变，不跳转）", async () => {
    let first = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/contract/generate" && init?.method === "POST") {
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
    await user.click(screen.getByRole("button", { name: "创建课程设计" }));

    expect(await screen.findByText(/请求失败/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("课程设计页：c-a1b2c3")).toBeInTheDocument();

    const calls = generateCalls(fetchMock);
    expect(calls).toHaveLength(2);
    expect(headersOf(calls[1])["Idempotency-Key"]).toBe(headersOf(calls[0])["Idempotency-Key"]);
  });

  it("IDEMPOTENCY_KEY_REUSED 显示可读文案，修改描述后换新 key 成功跳转", async () => {
    let attempts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/contract/generate" && init?.method === "POST") {
        attempts += 1;
        if (attempts === 1) return json({ code: "IDEMPOTENCY_KEY_REUSED" }, 409);
        return json({ ...GENERATED, courseId: "c-xyz" }, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "创建课程设计" }));

    expect(await screen.findByText(/已经提交过/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/你的学习目标/), "，还想学自我介绍");
    await user.click(screen.getByRole("button", { name: "创建课程设计" }));
    expect(await screen.findByText("课程设计页：c-xyz")).toBeInTheDocument();

    const calls = generateCalls(fetchMock);
    expect(headersOf(calls[1])["Idempotency-Key"]).not.toBe(headersOf(calls[0])["Idempotency-Key"]);
  });

  it("AI_UNAVAILABLE 显示受控文案（无配置词），同描述重试复用同一 key", async () => {
    let attempts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/contract/generate" && init?.method === "POST") {
        attempts += 1;
        if (attempts === 1) return json({ code: "AI_UNAVAILABLE", message: "未配置 AI provider" }, 503);
        return json(GENERATED, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "创建课程设计" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("AI 服务暂时不可用");
    expect(alert.textContent).not.toContain("AI_GATEWAY");
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("课程设计页：c-a1b2c3")).toBeInTheDocument();

    const calls = generateCalls(fetchMock);
    expect(headersOf(calls[1])["Idempotency-Key"]).toBe(headersOf(calls[0])["Idempotency-Key"]);
  });
});

describe("NL 创建页（Task 6：无前置问卷）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("表单只有一个自然语言输入：无下拉/单选/数字等结构化教学字段", async () => {
    const fetchMock = vi.fn(async () => json(GENERATED, 201));
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(screen.getByLabelText(/你的学习目标/)).toBeInTheDocument();
    expect(document.querySelectorAll("textarea")).toHaveLength(1);
    expect(document.querySelectorAll("select")).toHaveLength(0);
    expect(document.querySelectorAll('input[type="number"]')).toHaveLength(0);
    expect(screen.queryByLabelText(/学习者/)).toBeNull();
    expect(screen.queryByLabelText(/题型/)).toBeNull();
    expect(screen.queryByLabelText(/复习/)).toBeNull();
    expect(screen.getByRole("link", { name: "返回课程库" })).toHaveAttribute("href", "/author/courses");
  });

  it("提交 seed 而非 userBrief（请求体字段名）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/contract/generate" && init?.method === "POST") return json(GENERATED, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "创建一门 CFA Level II 课程");
    await user.click(screen.getByRole("button", { name: "创建课程设计" }));
    expect(await screen.findByText("课程设计页：c-a1b2c3")).toBeInTheDocument();
    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string) as Record<string, unknown>;
    expect(body.seed).toBe("创建一门 CFA Level II 课程");
    expect("userBrief" in body).toBe(false);
  });
});
