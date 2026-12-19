import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";
import type { CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-val-"));
  tempRoots.push(root);
  const assetPath = join(root, "legacy.html");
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
  return new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts: new DraftStore(join(root, "drafts")),
    published: new PublishedStore(join(root, "published")),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot: root
  });
}

describe("AuthoringService.validateDraft", () => {
  it("rejects a skeleton without content, then accepts it after mounting", async () => {
    const service = await makeService();
    const input: CreateCourseInput = {
      id: "c",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
    };
    await service.createCourse(input, "k-create");

    let result = await service.validateDraft("c");
    expect(result.valid).toBe(false);
    expect(result.errors.some((error) => error.code === "NO_CONTENT")).toBe(true);

    await service.mountContent("c", "m1--l1", "legacy-1", 1);
    result = await service.validateDraft("c");
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects structured content as unsupported in Slice 4", async () => {
    const service = await makeService();
    const input: CreateCourseInput = {
      id: "c",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
    };
    await service.createCourse(input, "k-create");
    // Structured content cannot arrive through the create payload (which has no
    // content field); it reaches a draft via the map editor's structure save,
    // which is exactly what Slice 4 validation must reject.
    await service.saveDraftStructure("c", 1, [
      { id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L", content: { type: "structured", file: "lessons/m1--l1.json" } }] }
    ]);
    const result = await service.validateDraft("c");
    expect(result.errors.some((error) => error.code === "STRUCTURED_UNSUPPORTED")).toBe(true);
  });
});
