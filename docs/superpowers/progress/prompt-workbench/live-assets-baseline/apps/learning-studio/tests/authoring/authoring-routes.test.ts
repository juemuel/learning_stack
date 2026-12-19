import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeApp() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-routes-"));
  tempRoots.push(runtimeRoot);
  const assetPath = join(runtimeRoot, "legacy.html");
  await writeFile(assetPath, "<!doctype html><title>旧页</title>", "utf8");
  const courses: CourseSummary[] = [{
    id: "src-course",
    title: "旧课程",
    sourcePath: "src-course",
    status: "not-started",
    currentVersion: null,
    legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }],
    versions: [],
    warningCount: 0
  }];
  const assets = new Map<string, ResolvedLegacyAsset>([["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]]);
  const app = await buildServer({ catalog: createFakeCatalog({ courses, assets }), runtimeRoot });
  return { app };
}

const COURSE_BODY = {
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }]
};

describe("authoring routes", () => {
  it("creates a draft and replays it with the same idempotency key", async () => {
    const { app } = await makeApp();
    const create = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    expect(create.statusCode).toBe(201);
    expect(create.json().draftRevision).toBe(1);

    const replay = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(create.json());

    const list = await app.inject({ method: "GET", url: "/api/authoring/courses" });
    expect(list.statusCode).toBe(200);
    expect(list.json().courses.some((course: { id: string }) => course.id === "my-course" && course.kind === "authored")).toBe(true);
    await app.close();
  });

  it("returns 400 INVALID_DRAFT (not 500) for an invalid or missing course id", async () => {
    const { app } = await makeApp();

    // Underscore / uppercase / punctuation all violate the spec §3.3 slug
    // charset ^[a-z0-9][a-z0-9-]*$ — a payload error, never a server fault.
    const badSlug = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k-bad" }, payload: { ...COURSE_BODY, id: "Bad_Course!" } });
    expect(badSlug.statusCode).toBe(400);
    expect(badSlug.json().code).toBe("INVALID_DRAFT");

    const { id: _omitted, ...noId } = COURSE_BODY;
    const missingId = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k-no-id" }, payload: noId });
    expect(missingId.statusCode).toBe(400);
    expect(missingId.json().code).toBe("INVALID_DRAFT");
    await app.close();
  });

  it("returns 409 COURSE_ID_TAKEN for a second creator and 404 DRAFT_NOT_FOUND for missing drafts", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    const second = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k2" }, payload: COURSE_BODY });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe("COURSE_ID_TAKEN");

    const missing = await app.inject({ method: "GET", url: "/api/authoring/courses/nope/draft" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("DRAFT_NOT_FOUND");
    await app.close();
  });

  it("mounts, validates, publishes, and serves the published revision over the learning API", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });

    const mount = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount", payload: { lessonId: "m1--l1", assetId: "legacy-1", draftRevision: 1 } });
    expect(mount.statusCode).toBe(200);
    expect(mount.json().draftRevision).toBe(2);

    const validate = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/validate" });
    expect(validate.json().valid).toBe(true);

    const publish = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-1" }, payload: { draftRevision: 2, expectedPublishedRevisionId: null } });
    expect(publish.statusCode).toBe(200);
    expect(publish.json().revisionId).toBe("rev-1");

    const courses = await app.inject({ method: "GET", url: "/api/courses" });
    const published = courses.json().courses.find((course: { id: string }) => course.id === "my-course");
    expect(published).toMatchObject({ source: "published", publishedRevisionId: "rev-1" });

    const lessonMeta = await app.inject({ method: "GET", url: "/api/courses/my-course/revisions/rev-1/lessons/m1--l1" });
    expect(lessonMeta.statusCode).toBe(200);
    expect(lessonMeta.json()).toMatchObject({ renderer: "legacy-html" });

    const content = await app.inject({ method: "GET", url: "/api/content/courses/my-course/revisions/rev-1/assets/m1--l1" });
    expect(content.statusCode).toBe(200);
    expect(content.headers["content-security-policy"]).toContain("sandbox");
    expect(content.body).toContain("旧页");
    await app.close();
  });

  it("returns 409 BASELINE_CHANGED when publishing a rolled-back stale baseline", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount", payload: { lessonId: "m1--l1", assetId: "legacy-1", draftRevision: 1 } });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-1" }, payload: { draftRevision: 2, expectedPublishedRevisionId: null } });

    // Bump the draft via a title change (PUT) so the next publish legitimately creates rev-2.
    const bump = await app.inject({ method: "PUT", url: "/api/authoring/courses/my-course/draft", payload: { draftRevision: 2, title: "示例课程", description: "改" } });
    expect(bump.json().draftRevision).toBe(3);
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-2" }, payload: { draftRevision: 3, expectedPublishedRevisionId: "rev-1" } });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/rollback", headers: { "idempotency-key": "rb-1" }, payload: { fromRevisionId: "rev-2" } });

    const response = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-3" }, payload: { draftRevision: 3, expectedPublishedRevisionId: "rev-1" } });
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe("BASELINE_CHANGED");
    await app.close();
  });

  it("returns 400 INVALID_DRAFT (not 500) when a body-carrying route receives no body or a null body", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });

    // POST publish with no body: was a 500 TypeError; must be a clean 400.
    const noBody = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-nb" } });
    expect(noBody.statusCode).toBe(400);
    expect(noBody.json().code).toBe("INVALID_DRAFT");

    // POST publish with a literal JSON null body: was a 500; must be 400.
    const nullBody = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-null", "content-type": "application/json" }, payload: "null" });
    expect(nullBody.statusCode).toBe(400);
    expect(nullBody.json().code).toBe("INVALID_DRAFT");

    // PUT draft with no body: was a 500; must be 400.
    const putNoBody = await app.inject({ method: "PUT", url: "/api/authoring/courses/my-course/draft" });
    expect(putNoBody.statusCode).toBe(400);
    expect(putNoBody.json().code).toBe("INVALID_DRAFT");

    // POST mount with no body: was a 500; must be 400.
    const mountNoBody = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount" });
    expect(mountNoBody.statusCode).toBe(400);
    expect(mountNoBody.json().code).toBe("INVALID_DRAFT");
    await app.close();
  });

  it("returns 404 REVISION_NOT_FOUND (not 500 ENOENT) when exporting a nonexistent revision", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    const res = await app.inject({ method: "POST", url: "/api/authoring/export", payload: { courseId: "my-course", revisionId: "rev-999" } });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("REVISION_NOT_FOUND");
    await app.close();
  });

  it("rejects non-conforming course/lesson ids with deterministic 404s at the route edge", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });

    const badCourse = await app.inject({ method: "GET", url: "/api/authoring/courses/Bad/draft" });
    expect(badCourse.statusCode).toBe(404);
    expect(badCourse.json().code).toBe("DRAFT_NOT_FOUND");

    const badLesson = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount", payload: { lessonId: "Bad_Lesson!", assetId: "legacy-1", draftRevision: 1 } });
    expect(badLesson.statusCode).toBe(404);
    expect(badLesson.json().code).toBe("LESSON_NOT_FOUND");
    await app.close();
  });

  it("returns 400 INVALID_DRAFT (not a raw ZodError 500) when PUT draft receives structurally malformed modules", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });

    // Module missing its `title` (and lessons) fails courseDraftSchema inside
    // the service — previously leaked as a raw ZodError → 500.
    const malformed = await app.inject({ method: "PUT", url: "/api/authoring/courses/my-course/draft", payload: { draftRevision: 1, modules: [{ id: "m1" }] } });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().code).toBe("INVALID_DRAFT");
    await app.close();
  });

  it("returns 400 INVALID_DRAFT (not a raw ZodError 500) when a create body has duplicate lesson ids", async () => {
    const { app } = await makeApp();

    // The body passes createCourseInputSchema (no uniqueness check there) but
    // the materialized draft violates courseDraftSchema's duplicate-lesson
    // superRefine — previously leaked as a raw ZodError → 500.
    const dupLessons = await app.inject({
      method: "POST",
      url: "/api/authoring/courses",
      headers: { "idempotency-key": "k-dup" },
      payload: { id: "dup-course", title: "D", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "A", goal: "" }, { id: "m1--l1", title: "B", goal: "" }] }] }
    });
    expect(dupLessons.statusCode).toBe(400);
    expect(dupLessons.json().code).toBe("INVALID_DRAFT");
    await app.close();
  });

  it("returns 404 REVISION_NOT_FOUND (not 500 ERR_FS_CP_EINVAL) when export courseId escapes the runtime tree", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount", payload: { lessonId: "m1--l1", assetId: "legacy-1", draftRevision: 1 } });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-1" }, payload: { draftRevision: 2, expectedPublishedRevisionId: null } });

    // A traversal courseId resolves back into the real published dir and made
    // exportCourse self-copy (source === dest) → 500; the charset gate rejects it.
    const res = await app.inject({ method: "POST", url: "/api/authoring/export", payload: { courseId: "../published/my-course", revisionId: "rev-1" } });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("REVISION_NOT_FOUND");
    await app.close();
  });
});
