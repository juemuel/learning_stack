// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { MistakeArchivePage } from "../../src/web/pages/MistakeArchivePage.js";
import type { LearningHomeDTO, MistakeArchiveEntry } from "../../src/shared/learning-home-contracts.js";

afterEach(cleanup);
const courses = ["cfa", "python", "broken"].map(courseId => ({ courseId, title: courseId.toUpperCase(), progress: { completed: 1, total: 2 }, nextChapter: null, review: { due: 0, wrongAnswerOpen: 1, mastered: 0 } }));
const home: LearningHomeDTO = { generatedAt: "2026-10-25T00:00:00.000Z", courses };
const entry = (itemId: string, status: MistakeArchiveEntry["status"], prompt: string): MistakeArchiveEntry => ({
  itemId, status, sourceBlueprintId: "v1", sourceActivityId: "a1", passStreak: status === "mastered" ? 3 : 0,
  nextReviewAt: "2026-10-26T00:00:00.000Z", createdAt: "2026-10-25T00:00:00.000Z", updatedAt: "2026-10-25T00:00:00.000Z",
  question: { id: itemId, type: "short-answer", prompt, knowledgePointIds: [], reviewable: true },
  history: [{ sessionStartedAt: "2026-10-25T00:00:00.000Z", result: "gap-found" }]
});

it("filters actual mistakes by status and course while preserving mastered history and partial failures", async () => {
  render(<MemoryRouter><MistakeArchivePage client={{ home: async () => home, mistakes: async id => {
    if (id === "broken") throw new Error("offline");
    return { courseId: id, entries: id === "cfa" ? [entry("open", "needs-review", "现金流发生在何时？"), entry("mastered", "mastered", "已巩固的原题")]
      : [entry("py", "pending", "如何声明变量？")] };
  } }}/></MemoryRouter>);
  expect(await screen.findByText("现金流发生在何时？")).toBeInTheDocument();
  expect(screen.getByText("如何声明变量？")).toBeInTheDocument();
  expect(screen.queryByText("已巩固的原题")).not.toBeInTheDocument();
  expect(screen.getByText(/BROKEN.*读取失败/)).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "查看当前课程 →" })[0]).toHaveAttribute("href", "/learn/courses/cfa");
  expect(screen.queryByRole("link", { name: /回看章节记录/ })).not.toBeInTheDocument();
  const user = userEvent.setup();
  await user.selectOptions(screen.getByLabelText("课程筛选"), "cfa");
  expect(screen.queryByText("如何声明变量？")).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("状态筛选"), "mastered");
  expect(screen.getByText("已巩固的原题")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "重练本课程错题" })).not.toBeInTheDocument();
});

it("retains a missing source record with its chapter provenance", async () => {
  const missing = { ...entry("missing", "pending", "hidden"), question: null };
  render(<MemoryRouter><MistakeArchivePage client={{ home: async () => ({ ...home, courses: [courses[0]!] }),
    mistakes: async () => ({ courseId: "cfa", entries: [missing] }) }}/></MemoryRouter>);
  expect(await screen.findByText(/原题来源暂不可读/)).toBeInTheDocument();
  expect(screen.getByText("来源章节：v1")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "重练本课程错题" })).not.toBeInTheDocument();
});
