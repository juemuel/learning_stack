import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "syllabus-fc-"));
  tempRoots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const events = new EventLog(join(root, "authoring", "events.jsonl"));
  const service = new SyllabusService({
    store,
    contractStore: new ContractStore(store.syllabusRoot),
    contractGenerator: null,
    generator: new FakeOutlineGenerator(),
    events,
    lock: new CourseLock(),
    quarantineRoot: join(root, "quarantine")
  });
  return { service, store, events, root };
}

describe("损坏状态 fail-closed（v2 复审收口）", () => {
  it("current.json 损坏（不可解析）→ readCurrentPointer 抛错；overview/activate 均拒绝（不再当空指针覆盖状态）", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "fc-gen-1");
    await writeFile(join(store.syllabusRoot, gen.courseId, "current.json"), "{ this is not json", "utf8");

    await expect(store.readCurrentPointer(gen.courseId)).rejects.toThrow(/损坏/);
    await expect(service.getOverview(gen.courseId)).rejects.toThrow(/损坏/);
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "fc-act-1")
    ).rejects.toThrow(/损坏/); // 无法绕过令牌检查去覆盖
  });

  it("current.json schema 不符 → 同样抛错；文件不存在 → 仍是合法空指针", async () => {
    const { service, store } = await makeService();
    const a = await service.generateOutline({ userBrief: "我想学日语" }, "fc-gen-2a");
    expect(await store.readCurrentPointer(a.courseId)).toEqual({ syllabusRevisionId: null, revisionNumber: null, activation: null }); // ENOENT = 合法

    const b = await service.generateOutline({ userBrief: "我想学英语" }, "fc-gen-2b");
    await writeFile(join(store.syllabusRoot, b.courseId, "current.json"), JSON.stringify({ bogus: true }), "utf8");
    await expect(store.readCurrentPointer(b.courseId)).rejects.toThrow(/损坏/);
  });

  it("versions/<courseId> 路径被文件占用（非 ENOENT 的 I/O 异常）→ hasAnySnapshot 抛错，不当『无快照』", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "fc-gen-3");
    await mkdir(join(store.versionsRoot), { recursive: true });
    await writeFile(join(store.versionsRoot, gen.courseId), "not-a-directory", "utf8"); // 占用路径
    await expect(store.hasAnySnapshot(gen.courseId)).rejects.toThrow();
    // 同样传导到 overview / activate 的锁定检查（fail-closed）
    await expect(service.getOverview(gen.courseId)).rejects.toThrow();
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "fc-act-3")
    ).rejects.toThrow();
  });

  it("snap 目录下存在不可解析的 manifest.json → hasAnySnapshot 返回 true（store 层 fail-closed 不变）；locked 改查 current", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "fc-gen-4");
    const snapDir = join(store.versionsRoot, gen.courseId, "syl-failclosed0001", "v1", "snap-x");
    await mkdir(snapDir, { recursive: true });
    await writeFile(join(snapDir, "manifest.json"), "{ truncated", "utf8");
    expect(await store.hasAnySnapshot(gen.courseId)).toBe(true); // store 层：无法排除已提交 → true
    const overview = await service.getOverview(gen.courseId);
    expect(overview.hasSnapshots).toBe(true);
    expect(overview.locked).toBe(false); // 2026-09-24 冻结语义：locked 查 current，不再由快照触发
  });

  it("库列表单课损坏不拖垮整页：损坏课程降级可见，健康课程照常列出", async () => {
    const { service, store } = await makeService();
    const healthy = await service.generateOutline({ userBrief: "我想学英语" }, "fc-gen-5h");
    const broken = await service.generateOutline({ userBrief: "我想学日语" }, "fc-gen-5b");
    await store.deleteDraft(broken.courseId); // 走到指针分支
    await writeFile(join(store.syllabusRoot, broken.courseId, "current.json"), "garbage", "utf8");

    const rows = await service.listAiCourses();
    expect(rows).toHaveLength(2); // 都可见
    const byId = new Map(rows.map((row) => [row.courseId, row]));
    expect(byId.get(healthy.courseId)).toMatchObject({ state: "draft", draftRevision: 0 });
    expect(byId.get(broken.courseId)).toMatchObject({ state: "activated", updatedAt: null }); // 降级行
  });

  it("startupRecovery 遇损坏 current.json 不崩溃：跳过该课，事件保持 started", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "fc-gen-6");
    const target = "syl-fc00000000000001";
    await events.appendStarted({
      key: "fc-rec-key",
      courseId: gen.courseId,
      action: "syllabus-activate",
      requestHash: "a".repeat(64),
      targetSyllabusRevisionId: target
    });
    await writeFile(join(store.syllabusRoot, gen.courseId, "current.json"), "garbage", "utf8");

    await expect(service.startupRecovery()).resolves.toMatchObject({ reconciled: expect.any(Number) }); // 不抛
    expect((await events.startedEvents()).some((e) => e.key === "fc-rec-key")).toBe(true); // 保持 started
  });
});
