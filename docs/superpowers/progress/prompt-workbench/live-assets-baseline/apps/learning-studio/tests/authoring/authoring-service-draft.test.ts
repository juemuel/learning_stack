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

async function makeService(withAsset = false) {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-draft-"));
  tempRoots.push(root);
  const assetPath = join(root, "legacy-l1.html");
  if (withAsset) await writeFile(assetPath, "<!doctype html><title>旧页</title>", "utf8");

  // The mountable asset belongs to a *different* legacy course (cross-course mount).
  const courses: CourseSummary[] = withAsset
    ? [{
        id: "src-course",
        title: "旧课程",
        sourcePath: "src-course",
        status: "not-started",
        currentVersion: null,
        legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }],
        versions: [],
        warningCount: 0
      }]
    : [];
  const assets = withAsset
    ? new Map<string, ResolvedLegacyAsset>([["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]])
    : new Map<string, ResolvedLegacyAsset>();

  const service = new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts: new DraftStore(join(root, "drafts")),
    published: new PublishedStore(join(root, "published")),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot: root
  });
  return service;
}

const INPUT: CreateCourseInput = {
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }]
};

describe("AuthoringService draft writes", () => {
  it("saveDraft bumps the revision and keeps the baseline untouched", async () => {
    const service = await makeService();
    await service.createCourse(INPUT, "k-create");
    const updated = await service.saveDraft("my-course", 1, { title: "改标题", description: "新描述" });
    expect(updated.draftRevision).toBe(2);
    expect(updated.title).toBe("改标题");
    expect(updated.baseContentRevisionId).toBeNull();
    await expect(service.saveDraft("my-course", 1, { title: "旧", description: "" })).rejects.toMatchObject({ status: 409, code: "DRAFT_STALE" });
  });

  it("mountContent snapshots a cross-course legacy asset into the draft; unmount clears it", async () => {
    const service = await makeService(true);
    await service.createCourse(INPUT, "k-create");
    const mounted = await service.mountContent("my-course", "m1--l1", "legacy-1", 1);
    expect(mounted.draftRevision).toBe(2);
    expect(mounted.modules[0].lessons[0].content).toEqual({ type: "legacy-html", assetId: "legacy-1", file: "lessons/m1--l1.html" });
    expect(await service.readDraftLessonFile("my-course", "m1--l1")).toContain("旧页");

    const unmounted = await service.unmountContent("my-course", "m1--l1", 2);
    expect(unmounted.modules[0].lessons[0].content).toBeNull();
    expect(await service.readDraftLessonFile("my-course", "m1--l1")).toBeNull();
  });

  it("mount rejects unknown assets and unknown lessons", async () => {
    const service = await makeService(false);
    await service.createCourse(INPUT, "k-create");
    await expect(service.mountContent("my-course", "m1--l1", "missing-asset", 1)).rejects.toMatchObject({ status: 404, code: "ASSET_NOT_FOUND" });
    await expect(service.mountContent("my-course", "nope", "legacy-1", 1)).rejects.toMatchObject({ status: 404, code: "LESSON_NOT_FOUND" });
  });

  it("rebase sets the baseline to the current pointer; never-published stays null", async () => {
    const service = await makeService();
    await service.createCourse(INPUT, "k-create");
    const rebased = await service.rebase("my-course", 1);
    expect(rebased.baseContentRevisionId).toBeNull();

    await service.writePointerForTest("my-course", "rev-3");
    const draft2 = await service.getDraft("my-course");
    const rebased2 = await service.rebase("my-course", draft2.draftRevision);
    expect(rebased2.baseContentRevisionId).toBe("rev-3");
  });
});
