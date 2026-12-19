import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import type { PublishedManifest } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeStore(): Promise<PublishedStore> {
  const root = await mkdtemp(join(tmpdir(), "authoring-published-"));
  tempRoots.push(root);
  return new PublishedStore(root);
}

const MANIFEST: PublishedManifest = {
  schemaVersion: 1,
  contentRevisionId: "rev-1",
  draftRevision: 3,
  idempotency: { key: "k1", requestHash: "h1" },
  publishedAt: "2026-09-02T00:00:00.000Z",
  course: { id: "my-course", title: "示例课程", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [] },
  files: [{ path: "lessons/l1.html", size: 4, sha256: "abc" }]
};

describe("PublishedStore", () => {
  it("reads an empty pointer for never-published courses", async () => {
    const store = await makeStore();
    expect(await store.readPointer("my-course")).toEqual({ revisionId: null, idempotency: null });
  });

  it("writes and reads back the pointer with its idempotency record", async () => {
    const store = await makeStore();
    await store.writePointer("my-course", { revisionId: "rev-1", idempotency: { key: "k1", requestHash: "h1" } });
    expect(await store.readPointer("my-course")).toEqual({ revisionId: "rev-1", idempotency: { key: "k1", requestHash: "h1" } });
  });

  it("lists revision directories sorted numerically and reads manifests", async () => {
    const store = await makeStore();
    const courseDir = join(store.publishedRoot, "my-course");
    for (const rev of ["rev-1", "rev-2"]) {
      await mkdir(join(courseDir, rev), { recursive: true });
    }
    await writeFile(join(courseDir, "rev-1", "manifest.json"), JSON.stringify(MANIFEST), "utf8");
    expect(await store.listRevisions("my-course")).toEqual(["rev-1", "rev-2"]);
    expect(await store.readManifest("my-course", "rev-1")).toEqual(MANIFEST);
    expect(await store.readManifest("my-course", "rev-9")).toBeNull();
  });
});
