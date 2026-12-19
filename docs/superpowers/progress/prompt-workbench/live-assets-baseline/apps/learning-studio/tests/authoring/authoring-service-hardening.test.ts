import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService, hashRequest } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";
import type { CourseDraft, CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

const INPUT: CreateCourseInput = {
  id: "c",
  title: "课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
};

/** DraftStore whose save() throws when armed (fails commitDraft). Signatures mirror the real DraftStore. */
class ArmedFailSaveStore extends DraftStore {
  public armed = false;
  override async save(courseId: string, draft: CourseDraft): Promise<void> {
    if (this.armed) throw new Error("injected save failure");
    return super.save(courseId, draft);
  }
}

/** DraftStore whose removeLessonFile always throws. */
class FailRemoveStore extends DraftStore {
  override async removeLessonFile(courseId: string, lessonId: string): Promise<void> {
    throw new Error("injected removeLessonFile failure");
  }
}

async function fixture(root: string): Promise<{ courses: CourseSummary[]; assets: Map<string, ResolvedLegacyAsset> }> {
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
  const assets = new Map<string, ResolvedLegacyAsset>([
    ["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]
  ]);
  return { courses, assets };
}

async function makeService(storeFactory?: (draftsRoot: string) => DraftStore) {
  const root = await mkdtemp(join(tmpdir(), "authoring-harden-"));
  tempRoots.push(root);
  const { courses, assets } = await fixture(root);
  const drafts = storeFactory ? storeFactory(join(root, "drafts")) : new DraftStore(join(root, "drafts"));
  const events = new EventLog(join(root, "authoring", "events.jsonl"));
  const service = new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts,
    published: new PublishedStore(join(root, "published")),
    events,
    lock: new CourseLock(),
    runtimeRoot: root
  });
  return { service, root, drafts, events };
}

/** Course "c" at draftRevision 2 with m1--l1 mounted (its snapshot file present). */
async function mountedCourse(storeFactory?: (draftsRoot: string) => DraftStore) {
  const ctx = await makeService(storeFactory);
  await ctx.service.createCourse(INPUT, "create-1");       // draftRevision 1
  await ctx.service.mountContent("c", "m1--l1", "legacy-1", 1); // draftRevision 2, snapshot written
  return ctx;
}

describe("readDraftLessonFile guards the draft binding", () => {
  it("rejects an unknown lesson with 404 LESSON_NOT_FOUND", async () => {
    const { service } = await mountedCourse();
    await expect(service.readDraftLessonFile("c", "no-such-lesson")).rejects.toMatchObject({ status: 404, code: "LESSON_NOT_FOUND" });
  });

  it("serves a mounted legacy-html lesson snapshot", async () => {
    const { service } = await mountedCourse();
    expect(await service.readDraftLessonFile("c", "m1--l1")).toContain("旧页");
  });

  it("refuses to serve an unmounted lesson even when a residual file remains on disk", async () => {
    const { service, root } = await mountedCourse();
    await service.unmountContent("c", "m1--l1", 2);
    // Simulate a failed deletion: put a residual snapshot back on disk.
    await writeFile(join(root, "drafts", "c", "lessons", "m1--l1.html"), "旧页残留", "utf8");
    expect(await service.readDraftLessonFile("c", "m1--l1")).toBeNull();
  });
});

describe("unmount is crash-safe: durable draft metadata is authoritative", () => {
  it("when the commit fails the file is kept and the original binding stays usable", async () => {
    let armedStore: ArmedFailSaveStore | undefined;
    const { service } = await mountedCourse((draftsRoot) => {
      armedStore = new ArmedFailSaveStore(draftsRoot);
      return armedStore;
    });
    const store = armedStore!;
    store.armed = true;
    await expect(service.unmountContent("c", "m1--l1", 2)).rejects.toThrow("injected save failure");
    const draft = await service.getDraft("c");
    expect(draft.draftRevision).toBe(2);
    expect(draft.modules[0].lessons[0].content).toEqual({ type: "legacy-html", assetId: "legacy-1", file: "lessons/m1--l1.html" });
    expect(await service.readDraftLessonFile("c", "m1--l1")).toContain("旧页");
  });

  it("when removing the lesson file fails the unmount still succeeds and the durable draft is content:null", async () => {
    const { service } = await mountedCourse((draftsRoot) => new FailRemoveStore(draftsRoot));
    const unmounted = await service.unmountContent("c", "m1--l1", 2);
    expect(unmounted.draftRevision).toBe(3);
    expect(unmounted.modules[0].lessons[0].content).toBeNull();
    const durable = await service.getDraft("c");
    expect(durable.modules[0].lessons[0].content).toBeNull();
    expect(await service.readDraftLessonFile("c", "m1--l1")).toBeNull();
  });
});

describe("reconcileOne tolerates a current.json without idempotency", () => {
  it("reconcile does not crash when current.json.idempotency is missing", async () => {
    const { service, root, events } = await mountedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1
    // Corrupt the pointer: keep revisionId but strip idempotency (legacy/corrupt shape).
    const currentFile = join(root, "published", "c", "current.json");
    const current = JSON.parse(await readFile(currentFile, "utf8")) as { revisionId: string; idempotency?: unknown };
    delete current.idempotency;
    await writeFile(currentFile, JSON.stringify(current), "utf8");
    // Seed a started publish event under a fresh key with the EXACT requestHash publish() will compute.
    const body = { draftRevision: 2, expectedPublishedRevisionId: "rev-1" as string | null };
    await events.appendStarted({ key: "publish-crash", courseId: "c", action: "publish", requestHash: hashRequest({ courseId: "c", action: "publish", body }) });
    // Retrying the key runs replayGate → reconcileOne on the seeded started event
    // with the idempotency-less pointer. It must NOT throw a raw TypeError: the
    // missing idempotency reconciles to aborted, the key is retryable, and the
    // unchanged draft (rev-1's manifest draftRevision still 2) no-ops to rev-1.
    const result = await service.publish("c", body, "publish-crash");
    expect(result.revisionId).toBe("rev-1");
  });
});

describe("reconcileOne tolerates an orphan manifest without idempotency", () => {
  it("does not crash when an orphan manifest.json lacks idempotency", async () => {
    const { service, root, events } = await mountedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // pointer + rev-1 manifest carry "publish-1"
    // Hand-write an ORPHAN revision package the pointer does not reference: VALID
    // JSON with NO idempotency key (the corrupt/legacy shape reconcileOne scans).
    await mkdir(join(root, "published", "c", "rev-2"), { recursive: true });
    await writeFile(join(root, "published", "c", "rev-2", "manifest.json"), JSON.stringify({ draftRevision: 999, publishedAt: "2026-09-02T00:00:00.000Z" }), "utf8");
    // Seed a started publish event under a fresh key with the EXACT requestHash publish() will compute.
    const body = { draftRevision: 2, expectedPublishedRevisionId: "rev-1" as string | null };
    await events.appendStarted({ key: "publish-crash", courseId: "c", action: "publish", requestHash: hashRequest({ courseId: "c", action: "publish", body }) });
    // Retrying the key runs replayGate → reconcileOne. The started key differs
    // from the pointer's key, so the non-committed quarantine branch scans rev-2.
    // Its idempotency-less manifest must read as "not written by this key" (no
    // match → no quarantine → aborted appended), never crash with a raw
    // TypeError. The unchanged draft (rev-1's manifest draftRevision still 2)
    // then no-ops to rev-1.
    const result = await service.publish("c", body, "publish-crash");
    expect(result.revisionId).toBe("rev-1");
    // rev-2 is an orphan nothing matched — it stays on disk, not quarantined.
    const dirs = await readdir(join(root, "published", "c"));
    expect(dirs).toContain("rev-2");
  });
});
