// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { SyllabusCoursePage } from "../../src/web/pages/SyllabusCoursePage.js";
import { CompletedVersionDetailsPage } from "../../src/web/pages/CompletedVersionDetailsPage.js";
import { VersionLearningPage } from "../../src/web/pages/VersionLearningPage.js";
import { CourseDetailPage } from "../../src/web/pages/CourseDetailPage.js";
import { ReviewCoursePage } from "../../src/web/pages/ReviewCoursePage.js";
import { ReviewSessionPage } from "../../src/web/pages/ReviewSessionPage.js";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import { ReviewStore } from "../../src/modules/review/review-store.js";
import { AdaptiveStore } from "../../src/modules/adaptive/adaptive-store.js";
import { eventually } from "../acceptance/adaptive-http-fixture.js";
import { httpHarness } from "../acceptance/adaptive-http-fixture.js";
import { createLearningClient, type LearningClient } from "../../src/web/api/learning-client.js";
import { observeCheckpointRefresh } from "./checkpoint-refresh-observer.js";
import { observeContinueRefresh } from "./continue-refresh-observer.js";
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.sessionStorage.clear(); });
it("actual React mode selection, activation, course entry, anchored checkpoint, read-only step, final checkpoint and original review use real HTTP", async () => {
  const nativeFetch = fetch;
  const h = await httpHarness();
  const finalCheckpoint = observeCheckpointRefresh(createLearningClient(), "step-2-binding");
  let sessionPosts = 0;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === "/api/learning/sessions" && init?.method === "POST") sessionPosts++;
    return nativeFetch(new URL(String(input), h.base), init);
  });
  const user = userEvent.setup();
  render(<MemoryRouter initialEntries={[`/author/syllabus/${h.courseId}`]}><Routes>
    <Route path="/author/syllabus/:courseId" element={<SyllabusCoursePage />} />
    <Route path="/learn/courses/:courseId" element={<CourseDetailPage />} />
    <Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage client={finalCheckpoint.client} />} />
        <Route path="/learn/courses/:courseId/versions/:blueprintId/details" element={<CompletedVersionDetailsPage />} />
    <Route path="/review/courses/:courseId" element={<ReviewCoursePage />} />
    <Route path="/review/courses/:courseId/sessions/:mode" element={<ReviewSessionPage />} />
  </Routes></MemoryRouter>);
  await user.click(await screen.findByRole("radio", { name: "逐 Activity 学习" }));
  await user.click(screen.getByRole("button", { name: "激活大纲" }));
  await user.click(await screen.findByRole("link", { name: /v1$/ }));
  await screen.findByText("100 元年利率 10%，两年后余额？", {}, { timeout: 4000 });
  expect(screen.getByRole("table")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "教学公式" }).querySelector("math msup")).not.toBeNull();
  expect(screen.getByRole("note")).toHaveTextContent("利息也会产生利息");
  expect(h.provider!.plans).toBe(1); expect(h.provider!.inputs).toHaveLength(1);
  await user.click(screen.getByRole("radio", { name: /120 元/ }));
  await user.click(screen.getByRole("button", { name: "提交答案" }));
  expect(await screen.findByText(/第二年本金应为 110/)).toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "121 元" }));
  await user.click(screen.getByRole("button", { name: "提交答案" }));
  await user.click(await screen.findByRole("button", { name: "我已读完，继续" }, { timeout: 4000 }));
  expect(screen.queryByRole("button", { name: "完成本版本" })).not.toBeInTheDocument();
  await screen.findByRole("radio", { name: "121 元" }, { timeout: 4000 });
  await user.click(screen.getByRole("radio", { name: "121 元" }));
  await user.click(screen.getByRole("button", { name: "提交答案" }));
  await act(async () => { await finalCheckpoint.completed; });
  await user.click(await screen.findByRole("button", { name: "完成本版本" }));
  expect(await screen.findByText("版本完成 🎉")).toBeInTheDocument();
  const run = (await h.store.listRuns()).find(run => run.blueprintId === "v1")!;
  expect((await h.store.readSession(run.sessionId))!.attempts.map(attempt => attempt.result)).toEqual(["incorrect", "correct", "correct"]);
  await user.click(screen.getByRole("link", { name: "去复习" }));
  await user.click(await screen.findByRole("link", { name: /错题重练/ }));
  expect(await screen.findByText("100 元年利率 10%，两年后余额？")).toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "121 元" }));
  await user.click(screen.getByRole("button", { name: /提交/ }));
  expect(await screen.findByText(/正确/)).toBeInTheDocument();
  await waitFor(async () => expect(await h.store.listRuns()).toHaveLength(2));

  // A fresh tab has no local session binding: the course's frozen identity must suffice.
  const archivedBefore = await h.store.readSession(run.sessionId);
  const progressBefore = (await h.request(`/api/courses/${h.courseId}/versions`)).body;
  cleanup();
  window.sessionStorage.clear();
  sessionPosts = 0;
  render(
    <MemoryRouter initialEntries={[`/learn/courses/${h.courseId}`]}>
      <Routes>
        <Route path="/learn/courses/:courseId" element={<CourseDetailPage />} />
        <Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage />} />
        <Route path="/learn/courses/:courseId/versions/:blueprintId/details" element={<CompletedVersionDetailsPage />} />
      </Routes>
    </MemoryRouter>
  );
  const archivedTitle = progressBefore.versions[0].title;
  await user.click(await screen.findByRole("link", { name: archivedTitle }));
  await screen.findByText(/已完成 · 只读查看/);
  expect(sessionPosts).toBe(0);
  const archivedDetails = (await h.request(`/api/courses/${h.courseId}/versions/v1/details`)).body;
  expect(archivedDetails.activities).toHaveLength(3);
  for (const activity of archivedDetails.activities) expect(screen.getByRole("heading", { name: activity.title })).toBeInTheDocument();
  expect(screen.getAllByRole("table")).toHaveLength(3);
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "展开回看" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "完成本版本" })).not.toBeInTheDocument();
  cleanup();
  const nextRun = (await h.store.listRuns()).find(candidate => candidate.blueprintId === "v2")!;
  window.sessionStorage.setItem(`adaptive-session:${h.courseId}:v1`, nextRun.sessionId);
  render(
    <MemoryRouter initialEntries={[`/learn/courses/${h.courseId}/versions/v1`]}>
      <Routes>
        <Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage />} />
        <Route path="/learn/courses/:courseId/versions/:blueprintId/details" element={<CompletedVersionDetailsPage />} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByText(/已完成 · 只读查看/);
  for (const activity of archivedDetails.activities) expect(screen.getByRole("heading", { name: activity.title })).toBeInTheDocument();
  expect(window.sessionStorage.getItem(`adaptive-session:${h.courseId}:v1`)).toBe(nextRun.sessionId);
  expect(sessionPosts).toBe(0);
  expect((await h.request("/api/learning/sessions", { courseId: h.courseId, blueprintId: "v1" }, "cannot-reopen")).status).toBe(409);
  expect(await h.store.readSession(run.sessionId)).toEqual(archivedBefore);
  expect((await h.request(`/api/courses/${h.courseId}/versions`)).body.versions[0]).toEqual(progressBefore.versions[0]);
}, 15000);

it.each(["progress", "review", "next-run"])("fresh React mount repairs HTTP completion after %s storage failure without replaying learning", async fault => {
  const nativeFetch = fetch; const h = await httpHarness(); await h.activate();
  let view = await eventually(h.view, v => v.activities.length === 1);
  const sessionId = view.session.sessionId;
  for (let order = 0; order < 3; order++) {
    view = await eventually(h.view, v => v.activities.length > order);
    const activitySnapshotId = view.activitySources[order].source.activitySnapshotId;
    const suffix = order === 1 ? "activities/step-1/complete" : "question-bindings/step-" + order + "-binding/attempts";
    expect((await h.request("/api/learning/sessions/" + sessionId + "/" + suffix, { activitySnapshotId, ...(order === 1 ? {} : { answer: "right" }) }, "done" + order)).status).toBe(200);
  }
  const before = (await h.store.readSession(sessionId))!;
  let failed = false;
  if (fault === "progress") {
    const original = LearningStore.prototype.saveProgress;
    vi.spyOn(LearningStore.prototype, "saveProgress").mockImplementation(async function(this: LearningStore, progress) { if (!failed && progress.completedBlueprintIds.includes("v1")) { failed = true; throw new Error("progress storage unavailable"); } return original.call(this, progress); });
  } else if (fault === "review") {
    const original = ReviewStore.prototype.saveItem;
    vi.spyOn(ReviewStore.prototype, "saveItem").mockImplementation(async function(this: ReviewStore, item) { if (!failed && item.questionId === "step-2-question") { failed = true; throw new Error("review storage unavailable"); } return original.call(this, item); });
  } else {
    const original = AdaptiveStore.prototype.ensurePending;
    vi.spyOn(AdaptiveStore.prototype, "ensurePending").mockImplementation(async function(this: AdaptiveStore, identity) { if (!failed && identity.blueprintId === "v2") { failed = true; throw new Error("pending storage unavailable"); } return original.call(this, identity); });
  }
  const completionPosts: string[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => { if (init?.method === "POST") completionPosts.push(String(input)); return nativeFetch(new URL(String(input), h.base), init); });
  const mount = (client?: LearningClient) => render(<MemoryRouter initialEntries={["/learn/courses/" + h.courseId + "/versions/v1"]}><Routes><Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage client={client} />} />
        <Route path="/learn/courses/:courseId/versions/:blueprintId/details" element={<CompletedVersionDetailsPage />} /></Routes></MemoryRouter>);
  const user = userEvent.setup(); mount();
  await user.click(await screen.findByRole("button", { name: "完成本版本" }));
  await waitFor(() => expect(failed).toBe(true));
  if (fault !== "progress") {
    await screen.findByRole("button", { name: "继续完成收尾" });
    expect(screen.queryByText("版本完成 🎉")).not.toBeInTheDocument();
  }
  await eventually(() => h.store.readSession(sessionId), session => session!.endedAt !== null);
  const endedAt = (await h.store.readSession(sessionId))!.endedAt;
  cleanup(); window.sessionStorage.clear();
  const pending = await h.view();
  expect(pending.completion).toEqual({ status: "pending" });
  expect(JSON.stringify(pending)).not.toMatch(/evidenceId|intentId|answer|correctChoiceId|accepted|adaptive-diagnostics/);
  const persisted = await h.store.readSession(sessionId);
  await h.view(); expect(await h.store.readSession(sessionId)).toEqual(persisted);
  const continued = observeContinueRefresh(createLearningClient(), sessionId);
  mount(continued.client); await user.click(await screen.findByRole("button", { name: "继续完成收尾" }));
  await act(async () => { await continued.completed; });
  await screen.findByText(/本版本已完成并归档/);
  expect((await h.view()).completion).toEqual({ status: "completed" });
  expect(completionPosts).toEqual(["/api/learning/sessions/" + sessionId + "/complete-version", "/api/learning/sessions/" + sessionId + "/continue"]);
  expect((await h.store.readSession(sessionId))!.endedAt).toBe(endedAt);
  expect((await h.store.readSession(sessionId))!.attempts).toEqual(before.attempts);
  expect(h.provider!.inputs.filter(input => input.identity.blueprintId === "v1")).toHaveLength(3);
  const versions = (await h.request("/api/courses/" + h.courseId + "/versions")).body.versions;
  expect(versions[0].completed).toBe(true);
  expect((await h.store.listRuns()).filter(run => run.blueprintId === "v2")).toHaveLength(1);
  expect((await h.request("/api/review/courses/" + h.courseId + "/queue")).body.entries).toHaveLength(2);
  await eventually(() => h.store.listRuns(), runs => runs.some(run => run.blueprintId === "v2" && run.activityRefs.length === 1));
}, 12000);
