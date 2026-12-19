import { describe, expect, it } from "vitest";
import { LearningHomeService } from "../../src/modules/learning/learning-home-service.js";
import type { AiCourseSummaryRow } from "../../src/shared/syllabus-contracts.js";
import type { LearningService } from "../../src/modules/learning/learning-service.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";

const course = (courseId: string, activated = true): AiCourseSummaryRow => ({
  courseId, title: courseId, state: activated ? "activated" : "draft",
  currentSyllabusRevisionId: activated ? "syl-test" : null,
  draftRevision: null, contractRevisionId: null, updatedAt: null
});
type Versions = Awaited<ReturnType<LearningService["versionStatuses"]>>;
const versions = (courseId: string): Versions => ({ courseId, syllabusRevisionId: "syl-test", versions: [
  { blueprintId: "v1", title: "已学章节", completed: true, hasSnapshot: true, generationStatus: "succeeded" },
  { blueprintId: "v2", title: "下一章", completed: false, hasSnapshot: false, runtimeMode: "adaptive-activity", ready: true, generationStatus: "running" },
  { blueprintId: "v3", title: "后续章节", completed: false, hasSnapshot: true, generationStatus: "succeeded" }
] });
const summary = async (courseId: string) => ({ courseId, pending: 2, due: 3, mastered: 1, needsReview: 1, wrongAnswerOpen: 2 });

describe("learning home read model", () => {
  const catalog = { scan: async () => ({ scannedAt: "2026-10-25T00:00:00.000Z", warnings: [], courses: ["cfa", "japanese"].map(id => ({
    id, title: `原课程 ${id}`, status: "in-progress" as const, sourcePath: "private/archive", currentVersion: "v1", versions: [], legacyAssets: [], warningCount: 0
  })) }) };

  it("keeps existing courses on the home without duplicating activated course identities or exposing archive paths", async () => {
    const service = new LearningHomeService({ syllabus: { listAiCourses: async () => [course("cfa")] },
      learning: { versionStatuses: async id => versions(id) }, review: { summary }, catalog });
    const home = await service.getHome();
    expect(home.courses[0]!.title).toBe("原课程 cfa");
    expect(home.library).toEqual({ unavailable: false, courses: [{ courseId: "japanese", title: "原课程 japanese" }] });
    expect(JSON.stringify(home)).not.toContain("private/archive");
  });

  it("does not hide existing courses when the AI course list fails and does not call missing course data empty", async () => {
    const service = new LearningHomeService({ syllabus: { listAiCourses: async () => { throw new Error("private error"); } },
      learning: { versionStatuses: async id => versions(id) }, review: { summary }, catalog });
    const home = await service.getHome();
    expect(home.coursesUnavailable).toBe(true);
    expect(home.library!.courses.map(course => course.courseId)).toEqual(["cfa", "japanese"]);
    const brokenCatalog = new LearningHomeService({ ...serviceDeps(), catalog: { scan: async () => { throw new Error("private path"); } } });
    const partial = await brokenCatalog.getHome();
    expect(partial.library).toEqual({ unavailable: true, courses: [] });
    expect(partial.courses).toHaveLength(1);
  });

  function serviceDeps() { return { syllabus: { listAiCourses: async () => [course("cfa")] }, learning: { versionStatuses: async (id: string) => versions(id) }, review: { summary } }; }
  it("registers the read-only home and archive endpoints in the application with uncached empty states", async () => {
    const root = await mkdtemp(join(tmpdir(), "learning-home-http-"));
    const app = await buildServer({ catalog: new FileCourseCatalog(join(root, "data")), runtimeRoot: join(root, "runtime"),
      outlineGenerator: null, contractGenerator: null, versionGenerator: null, adaptiveGenerator: null, promptTrialGateway: null, answerJudge: null });
    try {
      const response = await app.inject({ method: "GET", url: "/api/learning/home" });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ courses: [] });
      expect(response.headers["cache-control"]).toBe("no-store");
      const mistakes = await app.inject({ method: "GET", url: "/api/review/courses/cfa/mistakes" });
      expect(mistakes.statusCode).toBe(200);
      expect(mistakes.json()).toEqual({ courseId: "cfa", entries: [] });
      expect((await app.inject({ method: "GET", url: "/api/review/courses/invalid%20id/mistakes" })).statusCode).toBe(404);
    } finally {
      await app.close();
      await rm(root, { recursive: true, force: true });
    }
  });
  it("selects the first unfinished chapter and supports ready adaptive content without a version snapshot", async () => {
    const service = new LearningHomeService({
      syllabus: { listAiCourses: async () => [course("cfa"), course("draft", false)] },
      learning: { versionStatuses: async id => versions(id) }, review: { summary }
    });
    const home = await service.getHome();
    expect(home.courses).toHaveLength(1);
    expect(home.courses[0]).toMatchObject({ courseId: "cfa", progress: { completed: 1, total: 3 },
      nextChapter: { blueprintId: "v2", title: "下一章", ready: true }, review: { due: 3, wrongAnswerOpen: 2 } });
  });

  it("preserves known review data on learning failure and marks missing data instead of zero", async () => {
    const service = new LearningHomeService({
      syllabus: { listAiCourses: async () => [course("good"), course("broken")] },
      learning: { versionStatuses: async id => { if (id === "broken") throw new Error("private path"); return versions(id); } },
      review: { summary: async id => { if (id === "good") throw new Error("private review path"); return summary(id); } }
    });
    const home = await service.getHome();
    expect(home.courses[0]).toMatchObject({ progress: { completed: 1, total: 3 }, review: null });
    expect(home.courses[1]).toMatchObject({ progress: null, nextChapter: null, review: { due: 3 } });
    expect(JSON.stringify(home)).not.toContain("private");
  });

  it("never offers direct study for recovery-required or unready chapters and represents fully completed courses", async () => {
    const service = new LearningHomeService({
      syllabus: { listAiCourses: async () => [course("blocked"), course("waiting"), course("done")] },
      learning: { versionStatuses: async id => ({ courseId: id, syllabusRevisionId: "syl-test", versions: [
        { blueprintId: "v1", title: "第一章", completed: id === "done", hasSnapshot: id === "done", ready: id === "blocked",
          runtimeMode: id === "blocked" ? "adaptive-activity" : undefined,
          generationStatus: id === "blocked" ? "recovery-required" : "running" }
      ] }) }, review: { summary }
    });
    const home = await service.getHome();
    expect(home.courses[0]!.nextChapter?.ready).toBe(false);
    expect(home.courses[1]!.nextChapter?.ready).toBe(false);
    expect(home.courses[2]).toMatchObject({ nextChapter: null, progress: { completed: 1, total: 1 } });
  });
});
