import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService, hashRequest } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { writePublishedRevision } from "../../src/modules/authoring/publish-writer.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseDraft, CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

/**
 * Each test hand-builds the durable state left by a crash at one of the five
 * §9.2 fault-injection points, then runs startupRecovery and asserts the
 * correct terminal outcome (completed / aborted), quarantine behavior, and that
 * the same key retries replay the original result instead of conflicting.
 */
async function makeHarness() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-crash-"));
  tempRoots.push(runtimeRoot);
  const service = new AuthoringService({
    catalog: createFakeCatalog(),
    drafts: new DraftStore(join(runtimeRoot, "drafts")),
    published: new PublishedStore(join(runtimeRoot, "published")),
    events: new EventLog(join(runtimeRoot, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot
  });
  return { service, runtimeRoot, events: new EventLog(join(runtimeRoot, "authoring", "events.jsonl")) };
}

const INPUT: CreateCourseInput = {
  id: "c",
  title: "课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: []
};

function synthDraft(overrides: Partial<CourseDraft> = {}): CourseDraft {
  return {
    id: "c",
    title: "课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [],
    draftRevision: 1,
    createdByIdempotency: { key: "create-1", requestHash: "create-h" },
    baseContentRevisionId: null,
    expectedPublishedRevisionId: null,
    updatedAt: "2026-09-02T00:00:00.000Z",
    ...overrides
  };
}

describe("Slice 4 crash-point fault injection (§9.2)", () => {
  it("① revision written before the pointer → publish aborted + rev-N quarantined", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const key = "pub-crash-1";
    const hash = hashRequest({ courseId: "c", action: "publish", body: { draftRevision: 1, expectedPublishedRevisionId: null } });
    await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
    await writePublishedRevision({
      publishedRoot: join(runtimeRoot, "published"),
      courseId: "c",
      revisionId: "rev-1",
      draft: synthDraft(),
      files: new Map(),
      idempotency: { key, requestHash: hash },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });
    // pointer intentionally NOT written (crash between §6.3 step 6 and step 7)

    await service.startupRecovery();

    expect((await events.latestTerminal(key))?.phase).toBe("aborted");
    expect(await readdir(join(runtimeRoot, "published", "c"))).not.toContain("rev-1");
    expect(await readdir(join(runtimeRoot, "quarantine"))).toContain("c-rev-1");
  });

  it("② pointer updated, completed event not written, baseline already saved → completed, nothing quarantined", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const drafts = new DraftStore(join(runtimeRoot, "drafts"));
    const draft = synthDraft();
    await drafts.create("c", draft);
    const key = "pub-crash-2";
    const hash = hashRequest({ courseId: "c", action: "publish", body: { draftRevision: 1, expectedPublishedRevisionId: null } });
    await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
    await writePublishedRevision({
      publishedRoot: join(runtimeRoot, "published"),
      courseId: "c",
      revisionId: "rev-1",
      draft,
      files: new Map(),
      idempotency: { key, requestHash: hash },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });
    await service.writePointerForTest("c", "rev-1", { key, requestHash: hash });
    // baseline already saved before the crash (publish §6.3 step 8 finished)
    await drafts.save("c", { ...draft, baseContentRevisionId: "rev-1" });

    await service.startupRecovery();

    expect((await events.latestTerminal(key))?.phase).toBe("completed");
    expect((await service.getDraft("c")).baseContentRevisionId).toBe("rev-1");
    expect(await readdir(join(runtimeRoot, "published", "c"))).toContain("rev-1");
    expect(await readdir(join(runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });

  it("③ rollback pointer moved, completed event not written → completed, old revisions preserved", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const draft = synthDraft();
    // Two legitimate prior publishes (rev-1, rev-2), each with a completed event.
    const published: Array<[string, string]> = [["rev-1", "prev-1"], ["rev-2", "prev-2"]];
    for (const [rev, key] of published) {
      const hash = `hash-${rev}`;
      const started = await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
      await writePublishedRevision({
        publishedRoot: join(runtimeRoot, "published"),
        courseId: "c",
        revisionId: rev,
        draft,
        files: new Map(),
        idempotency: { key, requestHash: hash },
        publishedAt: "2026-09-02T00:00:00.000Z"
      });
      await events.appendTerminal(started, "completed", { revisionId: rev, publishedAt: "" });
      await service.writePointerForTest("c", rev, { key, requestHash: hash });
    }
    // Crash point ③: rollback pointer already moved to rev-1, completed not written.
    const rbKey = "rollback-crash";
    const rbHash = hashRequest({ courseId: "c", action: "rollback", body: { fromRevisionId: "rev-2" } });
    await events.appendStarted({ key: rbKey, courseId: "c", action: "rollback", requestHash: rbHash });
    await service.writePointerForTest("c", "rev-1", { key: rbKey, requestHash: rbHash });

    await service.startupRecovery();

    const terminal = await events.latestTerminal(rbKey);
    expect(terminal?.phase).toBe("completed");
    expect(terminal?.result).toEqual({ revisionId: "rev-1" });
    const dirs = await readdir(join(runtimeRoot, "published", "c"));
    expect(dirs).toEqual(expect.arrayContaining(["rev-1", "rev-2"]));
    expect(await readdir(join(runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });

  it("④ create draft written, completed event not written → completed; same key retry replays the draft", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const drafts = new DraftStore(join(runtimeRoot, "drafts"));
    const hash = hashRequest({ courseId: "c", action: "create", body: INPUT });
    await events.appendStarted({ key: "create-crash", courseId: "c", action: "create", requestHash: hash });
    await drafts.create("c", synthDraft({ createdByIdempotency: { key: "create-crash", requestHash: hash } }));

    await service.startupRecovery();

    expect((await events.latestTerminal("create-crash"))?.phase).toBe("completed");
    // Same key retry returns the original draft — never 409 COURSE_ID_TAKEN.
    const replay = await service.createCourse(INPUT, "create-crash");
    expect(replay.id).toBe("c");
  });

  it("⑤ pointer updated, draft baseline not saved → completed + baseline repaired", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const drafts = new DraftStore(join(runtimeRoot, "drafts"));
    const draft = synthDraft(); // baseContentRevisionId stays null (metadata never written)
    await drafts.create("c", draft);
    const key = "pub-crash-5";
    const hash = hashRequest({ courseId: "c", action: "publish", body: { draftRevision: 1, expectedPublishedRevisionId: null } });
    await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
    await writePublishedRevision({
      publishedRoot: join(runtimeRoot, "published"),
      courseId: "c",
      revisionId: "rev-1",
      draft,
      files: new Map(),
      idempotency: { key, requestHash: hash },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });
    await service.writePointerForTest("c", "rev-1", { key, requestHash: hash });

    await service.startupRecovery();

    expect((await events.latestTerminal(key))?.phase).toBe("completed");
    expect((await service.getDraft("c")).baseContentRevisionId).toBe("rev-1"); // repaired by reconcileOne
    expect(await readdir(join(runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });
});
