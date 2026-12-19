import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkPublishedIntegrity } from "../../src/modules/authoring/integrity.js";
import type { PublishedManifest } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

function manifest(courseId: string, revisionId: string, overrides: Partial<PublishedManifest> = {}): PublishedManifest {
  return {
    schemaVersion: 1,
    contentRevisionId: revisionId,
    draftRevision: 1,
    idempotency: { key: "k1", requestHash: "h1" },
    publishedAt: "2026-09-02T00:00:00.000Z",
    course: { id: courseId, title: "T", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [] },
    files: [],
    ...overrides
  };
}

const LESSON_HTML = "<!doctype html><title>L</title>";
const LESSON_HASH = createHash("sha256").update(LESSON_HTML).digest("hex");

async function writeCourse(root: string, courseId: string, rev: string, m: PublishedManifest): Promise<void> {
  const dir = join(root, courseId, rev);
  await mkdir(join(dir, "lessons"), { recursive: true });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(m), "utf8");
  await writeFile(join(dir, "lessons", "l1.html"), LESSON_HTML, "utf8");
  await writeFile(join(root, courseId, "current.json"), JSON.stringify({ revisionId: rev, idempotency: null }), "utf8");
}

describe("checkPublishedIntegrity", () => {
  it("reports ok for a consistent package", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-integrity-"));
    tempRoots.push(root);
    const m = manifest("my-course", "rev-1", {
      files: [{ path: "lessons/l1.html", size: Buffer.byteLength(LESSON_HTML), sha256: LESSON_HASH }]
    });
    await writeCourse(root, "my-course", "rev-1", m);
    const result = await checkPublishedIntegrity(root);
    expect(result.courses).toHaveLength(1);
    expect(result.courses[0].ok).toBe(true);
    expect(result.courses[0].errors).toEqual([]);
  });

  it("rejects identity mismatches, traversal paths, bad hashes, and orphans", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-integrity-"));
    tempRoots.push(root);

    // Course A: identity mismatch (course.id != dir name).
    await writeCourse(root, "a", "rev-1", manifest("other-id", "rev-1"));

    // Course B: traversal path + wrong hash + an undeclared orphan file.
    await writeCourse(root, "b", "rev-1", manifest("b", "rev-1", {
      files: [
        { path: "../evil", size: 1, sha256: "abc" },
        { path: "lessons/l1.html", size: Buffer.byteLength(LESSON_HTML), sha256: "wrong" }
      ]
    }));
    await writeFile(join(root, "b", "rev-1", "lessons", "orphan.txt"), "x", "utf8");

    const result = await checkPublishedIntegrity(root);
    const byId = new Map(result.courses.map((course) => [course.courseId, course]));
    expect(byId.get("a")?.ok).toBe(false);
    expect(byId.get("a")?.errors.join(" ")).toContain("course.id");
    expect(byId.get("b")?.ok).toBe(false);
    const errs = byId.get("b")?.errors.join(" ") ?? "";
    expect(errs).toContain("escape");
    expect(errs).toContain("sha256");
    expect(errs).toContain("orphan");
  });
});
