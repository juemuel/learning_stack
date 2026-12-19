// Spec §6.2 runtime-I/O closure. Unlike the crash-point tests above (which
// hand-build a post-crash durable state and then run startupRecovery), these
// inject real I/O failures at individual store calls DURING real
// create/publish/rollback calls via vi.spyOn on the actual store instances.
// They prove the runtime catch closure closes each started event immediately
// (reconcileOne), quarantines an orphan the moment an aborted publish is
// detected, and leaves the event open when the reconcile repair itself fails so
// a later startupRecovery pass can retry it.
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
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

async function makeHarness() {
  // The tree carries one legacy asset course so real mountContent/publish calls
  // have content to copy into the revision package.
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-fault-"));
  tempRoots.push(runtimeRoot);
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
  const drafts = new DraftStore(join(runtimeRoot, "drafts"));
  const published = new PublishedStore(join(runtimeRoot, "published"));
  const events = new EventLog(join(runtimeRoot, "authoring", "events.jsonl"));
  const service = new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts,
    published,
    events,
    lock: new CourseLock(),
    runtimeRoot
  });
  return { service, runtimeRoot, drafts, published, events };
}

const INPUT: CreateCourseInput = {
  id: "c",
  title: "课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
};

/** Bring a course to draftRevision 2 with one mounted lesson so publish can run. */
async function publishable(h: Awaited<ReturnType<typeof makeHarness>>): Promise<void> {
  await h.service.createCourse(INPUT, "create-1");                 // draftRevision 1
  await h.service.mountContent("c", "m1--l1", "legacy-1", 1);       // draftRevision 2
}

describe("AuthoringService runtime I/O closure (§6.2)", () => {
  it("create: a draft-write failure aborts the started event and the same key may retry", async () => {
    const h = await makeHarness();
    vi.spyOn(h.drafts, "create").mockRejectedValueOnce(new Error("disk full"));
    await expect(h.service.createCourse(INPUT, "create-1")).rejects.toThrow("disk full");
    vi.mocked(h.drafts.create).mockRestore();

    expect((await h.events.latestTerminal("create-1"))?.phase).toBe("aborted");
    // The started event was closed as aborted → the same key may retry cleanly.
    await expect(h.service.createCourse(INPUT, "create-1")).resolves.toMatchObject({ id: "c" });
    expect((await h.events.latestTerminal("create-1"))?.phase).toBe("completed");
  });

  it("create: a completed-log failure still commits — the call returns the durable draft", async () => {
    const h = await makeHarness();
    vi.spyOn(h.events, "appendTerminal").mockRejectedValueOnce(new Error("log full"));
    // The draft was already written before the completed-log write failed;
    // reconcileOne closes the event as completed, so the caller sees SUCCESS
    // with the durable draft — never a false 5xx for a committed create.
    const created = await h.service.createCourse(INPUT, "create-1");
    expect(created.id).toBe("c");
    vi.mocked(h.events.appendTerminal).mockRestore();

    expect((await h.events.latestTerminal("create-1"))?.phase).toBe("completed");
    const replay = await h.service.createCourse(INPUT, "create-1"); // same key → replay, never COURSE_ID_TAKEN
    expect(replay.id).toBe("c");
  });

  it("create: a lost dir race (create resolves null) closes the event aborted and reports 409 COURSE_ID_TAKEN", async () => {
    const h = await makeHarness();
    vi.spyOn(h.drafts, "create").mockResolvedValueOnce(null);
    await expect(h.service.createCourse(INPUT, "create-race")).rejects.toMatchObject({ status: 409, code: "COURSE_ID_TAKEN" });
    vi.mocked(h.drafts.create).mockRestore();

    expect((await h.events.latestTerminal("create-race"))?.phase).toBe("aborted");
    // Same key may retry cleanly — never a completed replay, never a false 409.
    await expect(h.service.createCourse(INPUT, "create-race")).resolves.toMatchObject({ id: "c" });
    expect((await h.events.latestTerminal("create-race"))?.phase).toBe("completed");
  });

  it("publish: a pointer-write failure aborts and immediately quarantines the orphan revision", async () => {
    const h = await makeHarness();
    await publishable(h);
    vi.spyOn(h.published, "writePointer").mockRejectedValueOnce(new Error("disk full"));
    await expect(
      h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1")
    ).rejects.toThrow("disk full");
    vi.mocked(h.published.writePointer).mockRestore();

    // rev-1 was written before the pointer step failed → an orphan. reconcileOne
    // closes publish-1 as aborted and moves rev-1 to quarantine immediately — no
    // startup pass required.
    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("aborted");
    expect(await readdir(join(h.runtimeRoot, "published", "c"))).not.toContain("rev-1");
    expect(await readdir(join(h.runtimeRoot, "quarantine"))).toContain("c-rev-1");
    expect(await h.service.getDraft("c")).toMatchObject({ draftRevision: 2, baseContentRevisionId: null });
  });

  it("publish: a completed-log failure after the pointer commits → the call returns rev-1, nothing quarantined", async () => {
    const h = await makeHarness();
    await publishable(h);
    vi.spyOn(h.events, "appendTerminal").mockRejectedValueOnce(new Error("log full"));
    // current.json carries publish-1's idempotency, so reconcileOne closes the
    // event as completed (and repairs the draft baseline) — the committed
    // publish returns its durable result, not a false failure.
    const result = await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    expect(result.revisionId).toBe("rev-1");
    vi.mocked(h.events.appendTerminal).mockRestore();

    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("completed");
    expect(await readdir(join(h.runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
    expect(await h.service.getDraft("c")).toMatchObject({ baseContentRevisionId: "rev-1" });
  });

  it("publish: a one-off baseline-save failure is repaired by reconcileOne — the call returns rev-1", async () => {
    const h = await makeHarness();
    await publishable(h);
    // The main path saves the baseline after the pointer commit (spec §9.2 ⑤).
    // Make exactly that one save fail; reconcileOne's repair retries it and the
    // committed publish returns its durable result, not a false failure.
    vi.spyOn(h.drafts, "save").mockRejectedValueOnce(new Error("disk full"));
    const result = await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    expect(result.revisionId).toBe("rev-1");
    vi.mocked(h.drafts.save).mockRestore();

    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("completed");
    expect((await h.service.getDraft("c")).baseContentRevisionId).toBe("rev-1");
    expect(await readdir(join(h.runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });

  it("publish: when the reconcile repair ALSO fails, the started event stays open and startupRecovery retries it", async () => {
    const h = await makeHarness();
    await publishable(h);
    // Persistent failure: both the main-path baseline save AND reconcileOne's
    // repair throw, so the started event can never be closed right now.
    const saveSpy = vi.spyOn(h.drafts, "save").mockImplementation(async () => {
      throw new Error("disk still full");
    });
    await expect(
      h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1")
    ).rejects.toThrow("disk still full");
    saveSpy.mockRestore();

    // Started event is still OPEN (reconcileOne must NOT have closed it before
    // the repair succeeded — that is the ordering fix). A later recovery pass on
    // a healthy disk completes it.
    expect((await h.events.latestTerminal("publish-1"))?.phase).toBeUndefined();
    await h.service.startupRecovery();
    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("completed");
    expect((await h.service.getDraft("c")).baseContentRevisionId).toBe("rev-1");
  });

  it("rollback: a pointer-write failure aborts and leaves the pointer untouched", async () => {
    const h = await makeHarness();
    await publishable(h);
    await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");   // rev-1
    const rebased = await h.service.rebase("c", 2);                                                       // draftRevision 3
    await h.service.publish("c", { draftRevision: rebased.draftRevision, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2

    vi.spyOn(h.published, "writePointer").mockRejectedValueOnce(new Error("disk full"));
    await expect(h.service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1")).rejects.toThrow("disk full");
    vi.mocked(h.published.writePointer).mockRestore();

    expect((await h.events.latestTerminal("rollback-1"))?.phase).toBe("aborted");
    expect((await h.service.readPointer("c")).revisionId).toBe("rev-2"); // rollback never committed
    expect(await readdir(join(h.runtimeRoot, "published", "c"))).toEqual(expect.arrayContaining(["rev-1", "rev-2"]));
  });

  it("rollback: a completed-log failure after the pointer moved → the call returns rev-1", async () => {
    const h = await makeHarness();
    await publishable(h);
    await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");   // rev-1
    const rebased = await h.service.rebase("c", 2);                                                       // draftRevision 3
    await h.service.publish("c", { draftRevision: rebased.draftRevision, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2

    vi.spyOn(h.events, "appendTerminal").mockRejectedValueOnce(new Error("log full"));
    // current.json already points at rev-1 under rollback-1's idempotency, so
    // reconcileOne completes it and the committed rollback returns rev-1.
    const result = await h.service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1");
    expect(result.revisionId).toBe("rev-1");
    vi.mocked(h.events.appendTerminal).mockRestore();

    const terminal = await h.events.latestTerminal("rollback-1");
    expect(terminal?.phase).toBe("completed");
    expect(terminal?.result).toEqual({ revisionId: "rev-1" });
    expect(await readdir(join(h.runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });
});

describe("AuthoringService startup integrity is non-blocking (§6.5 step 5)", () => {
  it("startupRecovery resolves when a current revision is corrupt (declared file is a directory)", async () => {
    const h = await makeHarness();
    await publishable(h);
    await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1

    // Corrupt the CURRENT revision: replace the declared snapshot FILE with a
    // DIRECTORY of the same path. Integrity's containment check passes (the dir
    // is inside the revision) and the integrity readFile(dir) throws (EISDIR /
    // EPERM). Per spec §6.5 step 5 that pass must NOT block startup: recovery
    // resolves, leaving corrupt-tree details to the standalone runIntegrity()
    // endpoint.
    const lessonFile = join(h.runtimeRoot, "published", "c", "rev-1", "lessons", "m1--l1.html");
    await rm(lessonFile, { force: true });
    await mkdir(lessonFile, { recursive: true });

    await expect(h.service.startupRecovery()).resolves.toEqual({ reconciled: 0, quarantined: [] });
  });
});
