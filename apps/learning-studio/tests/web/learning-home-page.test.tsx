// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { LearningHomePage } from "../../src/web/pages/LearningHomePage.js";
import type { LearningHomeDTO } from "../../src/shared/learning-home-contracts.js";

afterEach(cleanup);
const home: LearningHomeDTO = { generatedAt: "2026-10-25T00:00:00.000Z", courses: [
  { courseId: "cfa", title: "CFA", progress: { completed: 2, total: 8 }, nextChapter: { blueprintId: "v3", title: "现金流时间轴", ready: true }, review: { due: 3, wrongAnswerOpen: 2, mastered: 1 } },
  { courseId: "python", title: "Python", progress: { completed: 0, total: 3 }, nextChapter: { blueprintId: "v1", title: "变量", ready: false }, review: null }
] };

it("offers direct study only for ready chapters and keeps unavailable review totals visibly incomplete", async () => {
  render(<MemoryRouter><LearningHomePage client={{ home: async () => home }}/></MemoryRouter>);
  expect(await screen.findByRole("link", { name: "继续学习：现金流时间轴" })).toHaveAttribute("href", "/learn/courses/cfa/versions/v3");
  expect(screen.getByRole("link", { name: "查看准备状态：变量" })).toHaveAttribute("href", "/learn/courses/python");
  expect(screen.getByRole("link", { name: /复习 CFA/ })).toHaveAttribute("href", "/review/courses/cfa/sessions/review");
  expect(screen.getByText(/部分数据暂不可用/)).toBeInTheDocument();
  expect(screen.getByRole("progressbar", { name: "CFA 章节完成进度" })).toHaveAttribute("aria-valuenow", "2");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "优先复习" }));
  const headings = screen.getAllByRole("heading", { level: 2 }).map(heading => heading.textContent);
  expect(headings.indexOf("到期复习")).toBeLessThan(headings.indexOf("接着学"));
});

it("recovers from a failed load without presenting a false empty success", async () => {
  let broken = true;
  render(<MemoryRouter><LearningHomePage client={{ home: async () => { if (broken) throw new Error("offline"); return home; } }}/></MemoryRouter>);
  expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法读取学习安排");
  expect(screen.queryByText(/还没有已激活/)).not.toBeInTheDocument();
  broken = false;
  await userEvent.setup().click(screen.getByRole("button", { name: "重新读取" }));
  expect(await screen.findByText("现金流时间轴")).toBeInTheDocument();
});

it("keeps an original course visible when there are no activated AI courses", async () => {
  render(<MemoryRouter><LearningHomePage client={{ home: async () => ({ generatedAt: home.generatedAt, courses: [],
    library: { unavailable: false, courses: [{ courseId: "jlpt", title: "我的日语课程" }] } }) }}/></MemoryRouter>);
  expect(await screen.findByRole("link", { name: "打开课程：我的日语课程" })).toHaveAttribute("href", "/learn/courses/jlpt");
  expect(screen.queryByText(/还没有已激活的 AI 课程/)).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "查看全部课程" })).toHaveAttribute("href", "/learn/courses");
});

it("labels failed course sources as incomplete instead of an empty library", async () => {
  render(<MemoryRouter><LearningHomePage client={{ home: async () => ({ generatedAt: home.generatedAt, courses: [],
    coursesUnavailable: true, library: { unavailable: true, courses: [] } }) }}/></MemoryRouter>);
  expect(await screen.findByText(/部分数据暂不可用/)).toBeInTheDocument();
  expect(screen.queryByText("从一门课程开始")).not.toBeInTheDocument();
});
