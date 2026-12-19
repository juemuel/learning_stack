import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeStore(): Promise<DraftStore> {
  const root = await mkdtemp(join(tmpdir(), "authoring-drafts-"));
  tempRoots.push(root);
  return new DraftStore(root);
}

function makeDraft(overrides: Partial<CourseDraft> = {}): CourseDraft {
  return {
    id: "my-course",
    title: "示例课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [],
    draftRevision: 1,
    createdByIdempotency: { key: "k1", requestHash: "h1" },
    baseContentRevisionId: null,
    expectedPublishedRevisionId: null,
    updatedAt: "2026-09-02T00:00:00.000Z",
    ...overrides
  };
}

describe("DraftStore", () => {
  it("create returns the draft; a second create returns null (atomic dir), then get still reads it", async () => {
    const store = await makeStore();
    const draft = makeDraft();
    expect(await store.create("my-course", draft)).toEqual(draft);
    expect(await store.create("my-course", makeDraft())).toBeNull();
    expect(await store.get("my-course")).toEqual(draft);
  });

  it("get returns null for missing drafts", async () => {
    const store = await makeStore();
    expect(await store.get("nope")).toBeNull();
  });

  it("save overwrites and get returns the new revision", async () => {
    const store = await makeStore();
    await store.create("my-course", makeDraft());
    const updated = makeDraft({ draftRevision: 2, title: "改过的" });
    await store.save("my-course", updated);
    expect(await store.get("my-course")).toEqual(updated);
  });

  it("writes and removes lesson content files inside the draft package", async () => {
    const store = await makeStore();
    await store.create("my-course", makeDraft());
    await store.writeLessonFile("my-course", "m1--l1", "<!doctype html><title>l1</title>");
    expect(await store.readLessonFile("my-course", "m1--l1")).toContain("<title>l1</title>");
    await store.removeLessonFile("my-course", "m1--l1");
    expect(await store.readLessonFile("my-course", "m1--l1")).toBeNull();
  });

  it("persists drafts as readable JSON on disk", async () => {
    const store = await makeStore();
    await store.create("my-course", makeDraft());
    const raw = JSON.parse(await readFile(join(store.draftsRoot, "my-course", "draft.json"), "utf8"));
    expect(raw.draftRevision).toBe(1);
  });
});
