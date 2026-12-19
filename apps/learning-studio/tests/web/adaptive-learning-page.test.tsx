// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { VersionLearningPage } from "../../src/web/pages/VersionLearningPage.js";
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });
function pending(status = "running") {
  return { runtimeMode: "adaptive-activity", session: { sessionId: "sess-1111111111111111", runId: "run-1111111111111111", lastActivityId: null, activityProgress: [{ activityId: "first", state: "completed" }, { activityId: "next", state: "not-started" }], attempts: [], endedAt: null }, activities: [], questions: [], activitySources: [], slots: [{ slotId: "first", title: "已完成步骤", state: "completed", ready: false }, { slotId: "next", title: "下一步骤", state: "not-started", ready: false }], generation: { status } };
}
function page() { render(<MemoryRouter initialEntries={["/learn/courses/cabc/versions/v1"]}><Routes><Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage />} /></Routes></MemoryRouter>); }
it("shows the complete activity directory with goals before future content is generated", async () => {
  const view = pending("failed");
  const slots = view.slots.map((slot, index) => ({ ...slot, goal: `独立学习目标${index + 1}` }));
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/versions")) return json({ versions: [{ blueprintId: "v1", title: "把规则用于实际问题", learningGoal: "能独立解决本版本的问题", completed: false }] });
    if (init?.method === "POST") return json({ session: { sessionId: view.session.sessionId } });
    return json({ ...view, slots });
  });
  page();
  const directory = await screen.findByRole("navigation", { name: "完整活动目录" });
  expect(within(directory).getByText("独立学习目标1")).toBeInTheDocument();
  expect(within(directory).getByText("独立学习目标2")).toBeInTheDocument();
  expect(within(directory).getByText("未开始")).toBeInTheDocument();
  expect(within(directory).getByText("已完成 1 / 2")).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("把规则用于实际问题");
  expect(screen.getByText("能独立解决本版本的问题")).toBeInTheDocument();
});
it("pending adaptive view waits for every planned slot and polls GET without generation POST", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { calls.push(`${init?.method ?? "GET"} ${url}`); if (url.endsWith("/versions")) return json({ versions: [{ blueprintId: "v1", completed: false, runtimeMode: "adaptive-activity" }] }); if (init?.method === "POST") return json({ session: { sessionId: "sess-1111111111111111" } }); return json(pending()); });
  page();
  expect(await screen.findByText(/正在生成下一步骤/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "完成本版本" })).not.toBeInTheDocument();
  expect(screen.getByText("下一步骤")).toHaveAttribute("aria-disabled", "true");
  await waitFor(() => expect(calls.filter(call => call.startsWith("GET /api/learning/sessions/")).length).toBeGreaterThan(1), { timeout: 3000 });
  expect(calls.filter(call => call.startsWith("POST"))).toEqual(["POST /api/learning/sessions"]);
});
it("a correct attempt in the prior activity cannot satisfy a reused binding in the next activity; mutation sends exact source and retains key after uncertain outcome", async () => {
  const user = userEvent.setup(); const view = pending("failed");
  const activity = { id: "next", title: "下一步骤", kind: "reading", purpose: "Learn", contentBlocks: [{ type: "formula", blockId: "formula", latex: "B_n=100(1+r)^n" }], questionBindings: [{ bindingId: "same", questionId: "q", required: true, placement: "activity-end", order: 0 }], completionRule: { type: "required-questions-correct" } };
  const v = { ...view, activities: [activity], questions: [{ id: "q", type: "single-choice", prompt: "下一步骤检查", choices: [{ id: "yes", text: "121" }], knowledgePointIds: [], reviewable: true }], activitySources: [{ activityId: "next", source: { kind: "activity-snapshot", runId: view.session.runId, activitySnapshotId: "act-snap-2222222222222222" } }], session: { ...view.session, attempts: [{ attemptId: "att-1111111111111111", activityId: "first", bindingId: "same", questionId: "q", result: "correct", submittedAt: "2026-10-08T00:00:00.000Z" }] } };
  const mutations: RequestInit[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { if (url.endsWith("/versions")) return json({ versions: [{ blueprintId: "v1", completed: false }] }); if (url.endsWith("/attempts")) { mutations.push(init!); if (mutations.length === 1) throw new Error("connection lost"); return json({ result: "incorrect", feedback: "Try again", activityCompleted: false }); } if (init?.method === "POST") return json({ session: { sessionId: view.session.sessionId } }); return json(v); });
  page(); await screen.findByText("下一步骤检查");
  expect(screen.queryByText("✓ 已答对")).not.toBeInTheDocument();
  await user.click(screen.getByRole("radio")); await user.click(screen.getByRole("button", { name: "提交答案" }));
  expect(await screen.findByText("connection lost")).toHaveAttribute("role", "alert");
  await user.click(screen.getByRole("button", { name: "提交答案" }));
  expect(await screen.findByText(/Try again/)).toBeInTheDocument();
  expect(JSON.parse(String(mutations[0]!.body))).toEqual({ answer: "yes", activitySnapshotId: "act-snap-2222222222222222" });
  expect((mutations[0]!.headers as Record<string, string>)["Idempotency-Key"]).toBe((mutations[1]!.headers as Record<string, string>)["Idempotency-Key"]);
});


it("refreshing a bound adaptive page reads the same session without a new POST", async () => {
  let starts = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/versions")) return json({ versions: [{ blueprintId: "v1", completed: false }] });
    if (init?.method === "POST") { starts++; return json({ session: { sessionId: "sess-1111111111111111" } }); }
    return json(pending("failed"));
  });
  page(); await screen.findByRole("button", { name: "重试生成下一步骤" });
  cleanup(); page(); await screen.findByRole("button", { name: "重试生成下一步骤" });
  expect(starts).toBe(1);
});

it.each([null, "2026-10-08T00:00:00.000Z"])("completion pending remains explicitly repairable at endedAt=%s", async endedAt => {
  const user = userEvent.setup(); const v = pending("succeeded");
  let finished = false; let continues = 0;
  const complete = { ...v, completion: { status: "pending" }, session: { ...v.session, endedAt, activityProgress: v.session.activityProgress.map(e => ({ ...e, state: "completed" })) }, slots: v.slots.map(e => ({ ...e, ready: true, state: "completed" })) };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/versions")) return json({ versions: [{ blueprintId: "v1", runtimeMode: "adaptive-activity", sessionId: v.session.sessionId, runId: v.session.runId }] });
    if (url.endsWith("/continue") && init?.method === "POST") { continues++; finished = true; return json({ status: "succeeded" }); }
    return json({ ...complete, completion: { status: finished ? "completed" : "pending" }, session: { ...complete.session, endedAt: finished ? "2026-10-08T00:00:00.000Z" : endedAt } });
  });
  page();
  await user.click(await screen.findByRole("button", { name: "继续完成收尾" }));
  expect(await screen.findByText(/本版本已完成并归档/)).toBeInTheDocument();
  expect(continues).toBe(1);
  expect(screen.queryByRole("button", { name: "继续完成收尾" })).not.toBeInTheDocument();
});
it("a fully archived view does not poll successful generation indefinitely", async () => {
  const v = pending("succeeded"); let reads = 0;
  const complete = { ...v, session: { ...v.session, endedAt: "2026-10-08T00:00:00.000Z", activityProgress: v.session.activityProgress.map(e => ({ ...e, state: "completed" })) }, slots: v.slots.map(e => ({ ...e, ready: true, state: "completed" })) };
  vi.stubGlobal("fetch", async (url: string) => { if (url.endsWith("/versions")) return json({ versions: [{ blueprintId: "v1", runtimeMode: "adaptive-activity", sessionId: v.session.sessionId, runId: v.session.runId }] }); reads++; return json(complete); });
  page(); await screen.findByText(/本版本已完成并归档/);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("已完成");
  const before = reads;
  await new Promise(resolve => setTimeout(resolve, 1150));
  expect(reads).toBe(before);
});

it.each(["queued", "running"])("an empty %s plan polls GET until the first published activity appears without generation POST", async status => {
  const calls: string[] = [];
  const empty = pending(status);
  const published = {
    ...empty,
    generation: { status: "succeeded" },
    slots: [{ slotId: "first", title: "首个已发布活动", state: "not-started", ready: true }],
    session: { ...empty.session, lastActivityId: "first", activityProgress: [{ activityId: "first", state: "not-started" }] },
    activities: [{ id: "first", title: "首个已发布活动", kind: "reading", purpose: "Learn", contentBlocks: [{ type: "prose", blockId: "first-body", paragraphs: ["规划完成后的首步正文"] }], questionBindings: [], completionRule: { type: "content-read" } }],
    activitySources: [{ activityId: "first", source: { kind: "activity-snapshot", runId: empty.session.runId, activitySnapshotId: "act-snap-2222222222222222" } }]
  };
  let reads = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.endsWith("/versions")) return json({ versions: [{ blueprintId: "v1", runtimeMode: "adaptive-activity", sessionId: empty.session.sessionId, runId: empty.session.runId }] });
    reads++;
    return json(reads === 1 ? { ...empty, slots: [], session: { ...empty.session, activityProgress: [] } } : published);
  });
  page();
  await screen.findByText(/正在生成下一步骤/);
  expect(await screen.findByText("规划完成后的首步正文", {}, { timeout: 2500 })).toBeInTheDocument();
  expect(reads).toBeGreaterThan(1);
  expect(calls.filter(call => call.startsWith("POST"))).toEqual([]);
});
