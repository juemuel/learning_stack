// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { VersionLearningPage } from "../../src/web/pages/VersionLearningPage.js";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });
it("groups generated teaching sections, typesets formulas, and keeps anchored checkpoints in context", async () => {
  const blocks = [
    { type: "heading", blockId: "h1", level: 1, text: "未来值" },
    { type: "prose", blockId: "story", paragraphs: ["今天存入100元，每年增长5%。", String.raw`指数 $N$ 表示将 $(1+r)$ 连续乘 $N$ 次，而不是 $1+N\times r$。`] },
    { type: "formula", blockId: "formula", latex: String.raw`FV=PV\\times(1+r)^{N}`.replaceAll("\\\\", "\\") },
    { type: "heading", blockId: "h2", level: 1, text: "参数与示例" },
    { type: "prose", blockId: "example", paragraphs: ["第二年按照105元计息。"] },
    { type: "callout", blockId: "warning", tone: "warning", text: String.raw`注意 $N=2$ 不是乘以2。` },
    { type: "summary", blockId: "summary", points: [String.raw`公式 $FV=PV\times(1+r)^N$。`] },
    { type: "heading", blockId: "heading-only", level: 1, text: "下一步预告" }
  ];
  const view = { runtimeMode: "adaptive-activity", session: { sessionId: "sess-1111111111111111", runId: "run-1111111111111111", lastActivityId: null, activityProgress: [{ activityId: "a", state: "in-progress" }], attempts: [], endedAt: null }, activities: [{ id: "a", title: "复利", purpose: "理解本金变化", kind: "reading", contentBlocks: blocks, questionBindings: [{ bindingId: "anchor", questionId: "q1", placement: { anchorBlockId: "formula" }, order: 0, required: true }, { bindingId: "end", questionId: "q2", placement: "activity-end", order: 1, required: true }], completionRule: { type: "required-questions-correct" } }], questions: ["q1", "q2"].map((id, index) => ({ id, type: "single-choice", prompt: index ? "收尾检查" : "就地检查", choices: [{ id: "x", text: "105" }], knowledgePointIds: [], reviewable: true })), activitySources: [{ activityId: "a", source: { kind: "activity-snapshot", runId: "run-1111111111111111", activitySnapshotId: "act-snap-2222222222222222" } }], slots: [{ slotId: "a", title: "复利", state: "in-progress", ready: true }], generation: { status: "succeeded" } };
  vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(url.endsWith("/versions") ? { versions: [{ blueprintId: "v1", runtimeMode: "adaptive-activity", sessionId: view.session.sessionId, runId: view.session.runId }] } : view), { headers: { "Content-Type": "application/json" } }));
  const { container } = render(<MemoryRouter initialEntries={["/learn/courses/cabc/versions/v1"]}><Routes><Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage />} /></Routes></MemoryRouter>);
  await screen.findByText("就地检查");
  expect(screen.getByRole("heading", { name: "未来值" }).closest(".teaching-section")).toContainElement(screen.getByText("今天存入100元，每年增长5%。"));
  expect(container.querySelector("math msup")).not.toBeNull();
  const explanation = Array.from(container.querySelectorAll("p")).find(p => p.textContent?.includes("指数"));
  expect(explanation?.querySelectorAll("math")).toHaveLength(4);
  expect(explanation?.textContent).toContain("×");
  expect(screen.getByRole("note").querySelector("math")).not.toBeNull();
  expect(container.querySelector(".teaching-section li math msup")).not.toBeNull();
  expect(screen.getByText("就地检查").closest(".teaching-section")?.contains(container.querySelector("math"))).toBe(true);
  expect(screen.getByRole("complementary", { name: "活动检查点" })).toContainElement(screen.getByText("收尾检查"));
  expect(screen.getAllByRole("button", { name: "提交答案" })).toHaveLength(2);
  expect(container.textContent).not.toContain("正确答案");
  expect(screen.getByRole("heading", { name: "下一步预告" }).closest(".teaching-section")).toBeNull();
  expect(container.querySelectorAll(".teaching-section")).toHaveLength(2);
});
