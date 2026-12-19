import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import type { CourseCatalog, CourseSummary } from "../../src/shared/api-contracts.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

const COURSE_ID = "languages--japanese--jlpt-n5";

const LEGACY_HTML = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>V1 学习记录 · JLPT N5</title></head>
<body>
  <h1>V1 课程导学与学习方法</h1>
  <script>alert("legacy interactive script")</script>
</body>
</html>`;

const STATE = {
  course: "JLPT N5 日语渐进式学习课程",
  state: "current",
  currentVersion: "v1",
  versions: [
    {
      id: "v1",
      title: "课程导学与学习方法",
      status: "reviewing",
      learnHtml: "docs/v1_learn.html",
      summaryHtml: "docs/v1_summary.html"
    }
  ]
};

const tempRoots: string[] = [];

async function createFixture(): Promise<{ catalog: CourseCatalog; lessonAssetId: string }> {
  const root = await mkdtemp(join(tmpdir(), "learning-studio-legacy-"));
  tempRoots.push(root);
  const docs = join(root, "languages", "japanese", "jlpt-n5", "docs");
  await mkdir(docs, { recursive: true });
  await writeFile(join(docs, "course-state.json"), JSON.stringify(STATE, null, 2), "utf8");
  await writeFile(join(docs, "progress.html"), "<!doctype html><title>进度</title>", "utf8");
  await writeFile(join(docs, "v1_learn.html"), LEGACY_HTML, "utf8");
  await writeFile(join(docs, "v1_summary.html"), "<!doctype html><title>V1 总结</title>", "utf8");

  const catalog = new FileCourseCatalog(root);
  const course = (await catalog.getCourse(COURSE_ID)) as CourseSummary;
  const lessonAsset = course.versions[0].legacyAssets.find((asset) => asset.kind === "lesson");
  expect(lessonAsset).toBeDefined();
  return { catalog, lessonAssetId: lessonAsset!.id };
}

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

describe("GET /api/courses/:courseId/legacy/:assetId", () => {
  it("serves a discovered legacy asset as sandboxed read-only HTML", async () => {
    const { catalog, lessonAssetId } = await createFixture();
    const app = await buildServer({ catalog });

    const response = await app.inject({
      method: "GET",
      url: `/api/courses/${COURSE_ID}/legacy/${lessonAssetId}`
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(response.body).toContain("V1 学习记录 · JLPT N5");
    expect(response.body).toContain("<script>");
    expect(response.headers["content-security-policy"]).toBe(
      "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:"
    );
    expect(response.headers["content-security-policy"]).toContain("sandbox");
    expect(response.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(response.headers["content-security-policy"]).not.toContain("allow-scripts");
    expect(response.headers["content-security-policy"]).not.toContain("allow-same-origin");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["cache-control"]).toBe("no-store");
    await app.close();
  });

  it("returns 404 LEGACY_ASSET_NOT_FOUND for unknown asset ids", async () => {
    const { catalog } = await createFixture();
    const app = await buildServer({ catalog });

    const response = await app.inject({
      method: "GET",
      url: `/api/courses/${COURSE_ID}/legacy/does-not-exist`
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: "LEGACY_ASSET_NOT_FOUND" });
    await app.close();
  });

  it("returns 404 for unknown courses without leaking asset lookups", async () => {
    const { catalog, lessonAssetId } = await createFixture();
    const app = await buildServer({ catalog });

    const response = await app.inject({
      method: "GET",
      url: `/api/courses/unknown--course/legacy/${lessonAssetId}`
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: "LEGACY_ASSET_NOT_FOUND" });
    await app.close();
  });

  it("returns 404 without leaking filesystem paths when the asset disappears after scan", async () => {
    const { catalog, lessonAssetId } = await createFixture();
    const resolved = await catalog.getLegacyAsset(COURSE_ID, lessonAssetId);
    expect(resolved).not.toBeNull();
    await rm(resolved!.absolutePath);

    const app = await buildServer({ catalog });
    const response = await app.inject({
      method: "GET",
      url: `/api/courses/${COURSE_ID}/legacy/${lessonAssetId}`
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: "LEGACY_ASSET_NOT_FOUND" });
    expect(response.body).not.toContain(resolved!.absolutePath);
    await app.close();
  });

  it("rejects path traversal values without ever reading them from the filesystem", async () => {
    const { catalog, lessonAssetId } = await createFixture();
    const app = await buildServer({ catalog });

    const encoded = await app.inject({
      method: "GET",
      url: `/api/courses/${COURSE_ID}/legacy/${encodeURIComponent("../../course-state.json")}`
    });
    expect(encoded.statusCode).toBe(404);
    expect(encoded.json()).toEqual({ code: "LEGACY_ASSET_NOT_FOUND" });

    const raw = await app.inject({
      method: "GET",
      url: `/api/courses/${COURSE_ID}/legacy/../../course-state.json`
    });
    expect(raw.statusCode).toBe(404);
    expect(raw.body).not.toContain("currentVersion");

    // Security property: no path with traversal segments ever reached fs.readFile.
    const readCalls = vi.mocked(readFile).mock.calls;
    expect(readCalls.length).toBeGreaterThan(0);
    for (const call of readCalls) {
      const path = String(call[0]);
      expect(path.includes("..")).toBe(false);
    }
    expect(lessonAssetId).not.toContain("..");
    await app.close();
  });
});
