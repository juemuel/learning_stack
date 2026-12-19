import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import type { PublishedManifest } from "../../src/shared/authoring-contracts.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

const SANDBOX_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

const MANIFEST: PublishedManifest = {
  schemaVersion: 1,
  contentRevisionId: "rev-1",
  draftRevision: 2,
  idempotency: { key: "k1", requestHash: "h1" },
  publishedAt: "2026-09-02T00:00:00.000Z",
  course: {
    id: "pub-course",
    title: "已发布课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [{ id: "m1", title: "模块", lessons: [{ id: "m1--l1", title: "第一课", goal: "目标", content: { type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" } }] }]
  },
  files: [{ path: "lessons/m1--l1.html", size: 30, sha256: "nope" }]
};

async function makeApp() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "registry-routes-"));
  tempRoots.push(runtimeRoot);

  // Valid published course: rev-1 with one sandboxed HTML lesson.
  const pubDir = join(runtimeRoot, "published", "pub-course", "rev-1");
  await mkdir(join(pubDir, "lessons"), { recursive: true });
  await writeFile(join(pubDir, "manifest.json"), JSON.stringify(MANIFEST), "utf8");
  await writeFile(join(pubDir, "lessons", "m1--l1.html"), "<!doctype html><title>已发布内容</title>", "utf8");
  await writeFile(join(runtimeRoot, "published", "pub-course", "current.json"), JSON.stringify({ revisionId: "rev-1", idempotency: null }), "utf8");

  // Secret planted outside the published tree but inside the runtime root: an
  // assetId traversal that escapes four directories must never serve it.
  await writeFile(join(runtimeRoot, "leak.html"), "<!doctype html><title>LEAKED SECRET</title>", "utf8");

  // Shape-malformed published course: parseable JSON but no `course` field.
  const brokenDir = join(runtimeRoot, "published", "broken-course", "rev-1");
  await mkdir(brokenDir, { recursive: true });
  await writeFile(
    join(brokenDir, "manifest.json"),
    JSON.stringify({ schemaVersion: 1, contentRevisionId: "rev-1", draftRevision: 1, idempotency: { key: "k2", requestHash: "h2" }, publishedAt: "2026-09-02T00:00:00.000Z", files: [] }),
    "utf8"
  );
  await writeFile(join(runtimeRoot, "published", "broken-course", "current.json"), JSON.stringify({ revisionId: "rev-1", idempotency: null }), "utf8");

  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot });
  return app;
}

describe("published learning routes", () => {
  it("lists published courses merged with legacy and does not leak drafts", async () => {
    const app = await makeApp();
    const response = await app.inject({ method: "GET", url: "/api/courses" });
    expect(response.statusCode).toBe(200);
    const courses = response.json().courses;
    const published = courses.find((course: { id: string }) => course.id === "pub-course");
    expect(published).toMatchObject({
      source: "published",
      title: "已发布课程",
      status: "not-started",
      publishedRevisionId: "rev-1",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "模块", lessons: [{ id: "m1--l1", title: "第一课" }] }]
    });
    await app.close();
  });

  it("serves revision-pinned lesson metadata and sandboxed content", async () => {
    const app = await makeApp();
    const meta = await app.inject({ method: "GET", url: "/api/courses/pub-course/revisions/rev-1/lessons/m1--l1" });
    expect(meta.statusCode).toBe(200);
    expect(meta.json()).toMatchObject({ id: "m1--l1", title: "第一课", goal: "目标", renderer: "legacy-html", contentRef: { assetId: "m1--l1" } });

    const content = await app.inject({ method: "GET", url: "/api/content/courses/pub-course/revisions/rev-1/assets/m1--l1" });
    expect(content.statusCode).toBe(200);
    expect(content.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(content.headers["content-security-policy"]).toBe(SANDBOX_CSP);
    expect(content.headers["content-security-policy"]).toContain("sandbox");
    expect(content.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(content.headers["content-security-policy"]).not.toContain("allow-scripts");
    expect(content.headers["content-security-policy"]).not.toContain("allow-same-origin");
    expect(content.headers["x-content-type-options"]).toBe("nosniff");
    expect(content.headers["referrer-policy"]).toBe("no-referrer");
    expect(content.headers["cache-control"]).toBe("no-store");
    expect(content.body).toContain("已发布内容");

    const missing = await app.inject({ method: "GET", url: "/api/courses/pub-course/revisions/rev-9/lessons/m1--l1" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("REVISION_NOT_FOUND");
    await app.close();
  });

  it("rejects encoded asset traversal without ever reading outside the revision", async () => {
    const app = await makeApp();

    // Legitimate request first so the readFile spy has a baseline.
    const ok = await app.inject({ method: "GET", url: "/api/content/courses/pub-course/revisions/rev-1/assets/m1--l1" });
    expect(ok.statusCode).toBe(200);

    const slash = await app.inject({
      method: "GET",
      url: "/api/content/courses/pub-course/revisions/rev-1/assets/%2e%2e%2f%2e%2e%2f%2e%2e%2f%2e%2e%2fleak"
    });
    expect(slash.statusCode).toBe(404);
    expect(slash.json()).toEqual({ code: "ASSET_NOT_FOUND" });
    expect(slash.body).not.toContain("LEAKED");

    const backslash = await app.inject({
      method: "GET",
      url: "/api/content/courses/pub-course/revisions/rev-1/assets/%2e%2e%5c%2e%2e%5c%2e%2e%5c%2e%2e%5cleak"
    });
    expect(backslash.statusCode).toBe(404);
    expect(backslash.json()).toEqual({ code: "ASSET_NOT_FOUND" });

    // Security property: no path with traversal segments ever reached fs.readFile.
    const readCalls = vi.mocked(readFile).mock.calls;
    expect(readCalls.length).toBeGreaterThan(0);
    for (const call of readCalls) {
      expect(String(call[0]).includes("..")).toBe(false);
    }
    await app.close();
  });

  it("rejects encoded courseId traversal on both published routes", async () => {
    const app = await makeApp();

    const content = await app.inject({
      method: "GET",
      url: "/api/content/courses/%2e%2e%2fevil/revisions/rev-1/assets/m1--l1"
    });
    expect(content.statusCode).toBe(404);
    expect(content.json()).toEqual({ code: "ASSET_NOT_FOUND" });

    const meta = await app.inject({
      method: "GET",
      url: "/api/courses/%2e%2e%2fevil/revisions/rev-1/lessons/m1--l1"
    });
    expect(meta.statusCode).toBe(404);
    expect(meta.json()).toEqual({ code: "REVISION_NOT_FOUND" });

    for (const call of vi.mocked(readFile).mock.calls) {
      expect(String(call[0]).includes("..")).toBe(false);
    }
    await app.close();
  });

  it("skips shape-malformed published courses instead of crashing", async () => {
    const app = await makeApp();

    const list = await app.inject({ method: "GET", url: "/api/courses" });
    expect(list.statusCode).toBe(200);
    const courses = list.json().courses as Array<{ id: string }>;
    expect(courses.some((course) => course.id === "broken-course")).toBe(false);
    expect(courses.some((course) => course.id === "pub-course")).toBe(true);

    const meta = await app.inject({ method: "GET", url: "/api/courses/broken-course/revisions/rev-1/lessons/m1--l1" });
    expect(meta.statusCode).toBe(404);
    expect(meta.json()).toEqual({ code: "LESSON_NOT_FOUND" });

    await app.close();
  });
});
