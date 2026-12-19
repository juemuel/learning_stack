import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-"));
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
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }]
};

describe("AuthoringService.createCourse", () => {
  it("creates a draft with draftRevision 1 and records create idempotency", async () => {
    const { service } = await makeService();
    const draft = await service.createCourse(INPUT, "key-create-1");
    expect(draft.id).toBe("my-course");
    expect(draft.draftRevision).toBe(1);
    expect(draft.baseContentRevisionId).toBeNull();
    expect(draft.createdByIdempotency).toEqual({ key: "key-create-1", requestHash: expect.any(String) });
  });

  it("replays the same draft for the same idempotency key", async () => {
    const { service } = await makeService();
    const first = await service.createCourse(INPUT, "key-replay");
    const second = await service.createCourse(INPUT, "key-replay");
    expect(second).toEqual(first);
  });

  it("rejects a second create with a different key for the same slug", async () => {
    const { service } = await makeService();
    await service.createCourse(INPUT, "key-a");
    await expect(service.createCourse(INPUT, "key-b")).rejects.toMatchObject({ status: 409, code: "COURSE_ID_TAKEN" });
  });

  it("rejects the same key with a different request body (reuse)", async () => {
    const { service } = await makeService();
    await service.createCourse(INPUT, "key-reuse");
    await expect(
      service.createCourse({ ...INPUT, title: "不同标题" }, "key-reuse")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("rejects invalid course ids", async () => {
    const { service } = await makeService();
    await expect(service.createCourse({ ...INPUT, id: "Bad ID" }, "k1")).rejects.toThrow();
  });

  it("concurrent creates with different keys produce exactly one draft", async () => {
    const { service } = await makeService();
    const results = await Promise.allSettled([
      service.createCourse(INPUT, "key-c1"),
      service.createCourse(INPUT, "key-c2")
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ status: 409, code: "COURSE_ID_TAKEN" });
    expect((await service.getDraft("my-course"))?.draftRevision).toBe(1);
  });
});
