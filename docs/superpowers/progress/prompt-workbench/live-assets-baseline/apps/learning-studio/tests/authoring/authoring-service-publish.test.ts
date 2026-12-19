import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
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

/** Build a service over an EXISTING runtime tree (used to simulate a restart). */
async function makeServiceOver(runtimeRoot: string): Promise<AuthoringService> {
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
  return new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts: new DraftStore(join(runtimeRoot, "drafts")),
    published: new PublishedStore(join(runtimeRoot, "published")),
    events: new EventLog(join(runtimeRoot, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot
  });
}

/**
 * A course ready to publish: draft exists (draftRevision 1) and one lesson is
 * mounted (draftRevision 2). Subsequent draft changes go through saveDraft so
 * each bump is unambiguous.
 */
async function makePublishedCourse(): Promise<{ service: AuthoringService; runtimeRoot: string }> {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-svc-pub-"));
  tempRoots.push(runtimeRoot);
  const service = await makeServiceOver(runtimeRoot);
  const input: CreateCourseInput = {
    id: "c",
    title: "课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
  };
  await service.createCourse(input, "create-1");                    // draftRevision 1
  await service.mountContent("c", "m1--l1", "legacy-1", 1);          // draftRevision 2
  return { service, runtimeRoot };
}

async function bumpDraft(service: AuthoringService, from: number, title: string): Promise<void> {
  await service.saveDraft("c", from, { title, description: "" });
}

describe("AuthoringService.publish", () => {
  it("first publish succeeds when baseline, token, and pointer are all null", async () => {
    const { service } = await makePublishedCourse();
    const result = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    expect(result.revisionId).toBe("rev-1");
    expect(typeof result.publishedAt).toBe("string");

    const after = await service.getDraft("c");
    expect(after.baseContentRevisionId).toBe("rev-1");
    const dirs = await readdir(join(await service.publishedRootForTest(), "c"));
    expect(dirs).toContain("rev-1");
  });

  it("replays the same revision for the same idempotency key", async () => {
    const { service } = await makePublishedCourse();
    const first = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-replay");
    const second = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-replay");
    expect(second).toEqual(first);
  });

  it("rejects a stale draft revision with DRAFT_STALE", async () => {
    const { service } = await makePublishedCourse();
    await expect(service.publish("c", { draftRevision: 0, expectedPublishedRevisionId: null }, "publish-stale")).rejects.toMatchObject({ status: 409, code: "DRAFT_STALE" });
  });

  it("publishing an unchanged draft returns the current revision without creating a new one (spec §9.1)", async () => {
    const { service, runtimeRoot } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1

    // Same draft, NEW key → existing revision returned, no rev-2.
    const again = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-1" }, "publish-1b");
    expect(again.revisionId).toBe("rev-1");

    const dirs = await readdir(join(runtimeRoot, "published", "c"));
    expect(dirs.filter((name) => /^rev-\d+$/.test(name))).toEqual(["rev-1"]);
  });

  it("no-op publish is durable: restart replay works and a different body on the same key returns 409", async () => {
    const { service, runtimeRoot } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1

    // Same draft, NEW key → no-op returns rev-1, creates no rev-2, and records
    // a shared-id started→completed event under publish-1b.
    const noop = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-1" }, "publish-1b");
    expect(noop.revisionId).toBe("rev-1");

    // Restart: a brand-new service over the same runtime tree.
    const restarted = await makeServiceOver(runtimeRoot);

    // Same key + same body replays the completed event (rev-1 back, no error).
    const replay = await restarted.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-1" }, "publish-1b");
    expect(replay.revisionId).toBe("rev-1");

    // Same key + DIFFERENT body → the durable record is detected: 409 reuse.
    await expect(
      restarted.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1b")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });

    const dirs = await readdir(join(runtimeRoot, "published", "c"));
    expect(dirs.filter((name) => /^rev-\d+$/.test(name))).toEqual(["rev-1"]);
  });

  it("rejects a stale concurrency token even when the draft is unchanged (the §9.1 no-op must not bypass §6.3 checks)", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1

    // Same draft, but the caller's token points at a revision that is no longer
    // current. The no-op short circuit must NOT mask the mismatch: the §6.3
    // step-3 token + baseline checks run BEFORE the §9.1 unchanged-draft path.
    await expect(
      service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-9" }, "publish-stale-token")
    ).rejects.toMatchObject({ status: 409, code: "PUBLISHED_CHANGED" });
  });

  it("rejects a stale concurrency token with PUBLISHED_CHANGED once the pointer moved AND the draft changed", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1
    await bumpDraft(service, 2, "标题 2");                                                            // draftRevision 3
    await service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2
    await bumpDraft(service, 3, "标题 3");                                                            // draftRevision 4
    await expect(
      service.publish("c", { draftRevision: 4, expectedPublishedRevisionId: "rev-1" }, "publish-3")
    ).rejects.toMatchObject({ status: 409, code: "PUBLISHED_CHANGED" });
  });

  it("rejects publishing after a rollback with BASELINE_CHANGED, then succeeds after rebase", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1
    await bumpDraft(service, 2, "标题 2");                                                            // draftRevision 3
    await service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2
    await service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1");                          // pointer -> rev-1
    expect((await service.getDraft("c")).baseContentRevisionId).toBe("rev-2");                        // unchanged by rollback

    await expect(
      service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-3")
    ).rejects.toMatchObject({ status: 409, code: "BASELINE_CHANGED" });

    const rebased = await service.rebase("c", 3);                                                     // draftRevision 4, base rev-1
    const result = await service.publish("c", { draftRevision: rebased.draftRevision, expectedPublishedRevisionId: "rev-1" }, "publish-4");
    expect(result.revisionId).toBe("rev-3");                                                          // rev-2 still kept
    const dirs = await readdir(join(await service.publishedRootForTest(), "c"));
    expect(dirs).toContain("rev-2");
  });

  it("rollback moves the pointer backward and keeps old revisions", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    await bumpDraft(service, 2, "标题 2");
    await service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-2");
    const result = await service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1");
    expect(result.revisionId).toBe("rev-1");
    const dirs = await readdir(join(await service.publishedRootForTest(), "c"));
    expect(dirs).toContain("rev-1");
    expect(dirs).toContain("rev-2");
    expect(dirs.some((name) => name.startsWith(".publishing-"))).toBe(false);
  });

  it("rejects rollback when fromRevisionId does not match the pointer", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    await expect(service.rollback("c", { fromRevisionId: "rev-9" }, "rollback-x")).rejects.toMatchObject({ status: 409, code: "PUBLISHED_CHANGED" });
  });
});
