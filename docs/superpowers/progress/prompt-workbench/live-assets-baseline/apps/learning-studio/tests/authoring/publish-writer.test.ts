import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writePublishedRevision } from "../../src/modules/authoring/publish-writer.js";
import type { CourseDraft, PublishedManifest } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

const DRAFT: CourseDraft = {
  id: "my-course",
  title: "示例课程",
  description: "描述",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L", content: { type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" } }] }],
  draftRevision: 7,
  createdByIdempotency: { key: "ck", requestHash: "ch" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("writePublishedRevision", () => {
  it("writes an immutable package and manifest with sha256, leaving no temp dir", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-publish-"));
    tempRoots.push(root);
    const courseDir = join(root, "my-course");
    await writePublishedRevision({
      publishedRoot: root,
      courseId: "my-course",
      revisionId: "rev-1",
      draft: DRAFT,
      files: new Map([["lessons/m1--l1.html", Buffer.from("<!doctype html><title>L</title>")]]),
      idempotency: { key: "k1", requestHash: "h1" },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });

    const entries = await readdir(courseDir);
    expect(entries).toEqual(["rev-1"]);
    expect(entries.some((name) => name.startsWith(".publishing-"))).toBe(false);

    const html = await readFile(join(courseDir, "rev-1", "lessons", "m1--l1.html"), "utf8");
    expect(html).toContain("<title>L</title>");

    const manifest = JSON.parse(await readFile(join(courseDir, "rev-1", "manifest.json"), "utf8")) as PublishedManifest;
    expect(manifest.contentRevisionId).toBe("rev-1");
    expect(manifest.draftRevision).toBe(7);
    expect(manifest.idempotency).toEqual({ key: "k1", requestHash: "h1" });
    expect(manifest.files).toEqual([
      { path: "lessons/m1--l1.html", size: Buffer.byteLength("<!doctype html><title>L</title>"), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }
    ]);
    expect(manifest.course.modules[0].lessons[0].content).toEqual({ type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" });
  });

  it("rejects a pre-existing revision id (packages are immutable)", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-publish-"));
    tempRoots.push(root);
    await writePublishedRevision({ publishedRoot: root, courseId: "c", revisionId: "rev-1", draft: DRAFT, files: new Map(), idempotency: { key: "k1", requestHash: "h1" }, publishedAt: "2026-09-02T00:00:00.000Z" });
    await expect(
      writePublishedRevision({ publishedRoot: root, courseId: "c", revisionId: "rev-1", draft: DRAFT, files: new Map(), idempotency: { key: "k1", requestHash: "h1" }, publishedAt: "2026-09-02T00:00:00.000Z" })
    ).rejects.toThrow();
  });
});
