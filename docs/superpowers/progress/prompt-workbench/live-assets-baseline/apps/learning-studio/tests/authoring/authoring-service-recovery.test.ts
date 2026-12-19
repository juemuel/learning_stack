import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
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

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-rec-"));
  tempRoots.push(root);
  const service = new AuthoringService({
    catalog: createFakeCatalog(),
    drafts: new DraftStore(join(root, "drafts")),
    published: new PublishedStore(join(root, "published")),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot: root
  });
  return { service, root };
}

const INPUT: CreateCourseInput = {
  id: "c",
  title: "课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
};

describe("AuthoringService recovery and summary", () => {
  it("aborts a create whose draft was never written (latestTerminal exposes the aborted phase)", async () => {
    const { service, root } = await makeService();
    const events = new EventLog(join(root, "authoring", "events.jsonl"));
    const hash = hashRequest({ courseId: "c", action: "create", body: INPUT });
    await events.appendStarted({ key: "create-crash", courseId: "c", action: "create", requestHash: hash });

    await service.startupRecovery();

    const terminal = await events.latestTerminal("create-crash");
    expect(terminal?.phase).toBe("aborted");
    // Same key + same body may now retry (never treated as completed replay).
    await expect(service.createCourse(INPUT, "create-crash")).resolves.toMatchObject({ id: "c" });
  });

  it("quarantines an orphan revision that never completed", async () => {
    const { service, root } = await makeService();
    const strayDraft: CourseDraft = {
      id: "c",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [],
      draftRevision: 1,
      createdByIdempotency: { key: "create-1", requestHash: "h" },
      baseContentRevisionId: null,
      expectedPublishedRevisionId: null,
      updatedAt: "2026-09-02T00:00:00.000Z"
    };
    await writePublishedRevision({
      publishedRoot: join(root, "published"),
      courseId: "c",
      revisionId: "rev-9",
      draft: strayDraft,
      files: new Map(),
      idempotency: { key: "never-completed", requestHash: "h" },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });

    await service.startupRecovery();

    const quarantine = await readdir(join(root, "quarantine"));
    expect(quarantine).toContain("c-rev-9");
    expect(await readdir(join(root, "published", "c"))).not.toContain("rev-9");
  });

  it("summarize merges authored rows with hasUnpublishedChanges", async () => {
    const { service } = await makeService();
    await service.createCourse(INPUT, "create-1");
    const rows = await service.summarize();
    expect(rows.some((row) => row.id === "c" && row.kind === "authored" && row.hasUnpublishedChanges === true)).toBe(true);
  });

  it("leaves an orphan revision whose manifest has no idempotency in place (startupRecovery does not crash)", async () => {
    const { service, root } = await makeService();
    // Hand-build an orphan revision whose manifest is valid JSON but lacks the
    // idempotency field (legacy/corrupt shape). Its revision id matches no
    // pointer and no event references it, so the step-3 sweep must classify it
    // as un-attributable and leave it for the integrity endpoint — never crash.
    const revDir = join(root, "published", "c", "rev-9");
    await mkdir(revDir, { recursive: true });
    await writeFile(
      join(revDir, "manifest.json"),
      JSON.stringify({
        course: { id: "c", title: "T" },
        contentRevisionId: "rev-9",
        draftRevision: 1,
        files: [],
        publishedAt: "2026-09-02T00:00:00.000Z"
        // idempotency intentionally absent
      }),
      "utf8"
    );

    await expect(service.startupRecovery()).resolves.toEqual({ reconciled: 0, quarantined: [] });
    expect(await readdir(join(root, "published", "c"))).toContain("rev-9"); // left in place
  });
});
