import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import type { IdempotencyEvent } from "../../src/shared/authoring-contracts.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "syllabus-rec-"));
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
  return { service, store, events, quarantineRoot: join(root, "quarantine") };
}

/** 生成一门真实课程并返回其 content（供手写崩溃残局用）。 */
async function generateContent(service: SyllabusService, brief: string, key: string) {
  const gen = await service.generateOutline({ userBrief: brief }, key);
  const overview = await service.getOverview(gen.courseId);
  return {
    courseId: gen.courseId,
    content: {
      description: overview.draft!.description,
      userBrief: overview.draft!.userBrief ?? "",
      teachingNorms: overview.draft!.teachingNorms,
      versionBlueprints: overview.draft!.versionBlueprints
    }
  };
}

/** 在共享 EventLog 上追加一条 syllabus-activate started，返回其事件。 */
async function craftStarted(events: EventLog, courseId: string, key: string, target: string, requestHash = "a".repeat(64)): Promise<IdempotencyEvent> {
  return events.appendStarted({
    key,
    courseId,
    action: "syllabus-activate",
    requestHash,
    targetSyllabusRevisionId: target
  });
}

describe("SyllabusService 崩溃闭环（§5.7 / §15）", () => {
  it("窗口 A：指针+包已提交、completed 缺失（draft 未删/course 未更）→ startupRecovery 补 completed 并收尾", async () => {
    const { service, store, events } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语五十音", "rec-a-gen");
    const target = "syl-aaaabbbbccccdddd";
    const requestHash = "a".repeat(64);
    const started = await craftStarted(events, courseId, "rec-a-key", target, requestHash);
    const identity = { eventId: started.id, key: "rec-a-key", requestHash, targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null, "日语入门");
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });
    // draft 保留、course.current 未写 = 崩溃窗口残局

    const { reconciled, quarantined } = await service.startupRecovery();
    expect(reconciled).toBeGreaterThanOrEqual(1);
    expect(quarantined).toEqual([]);
    expect((await events.latestTerminal("rec-a-key"))?.phase).toBe("completed");
    expect(await store.readDraft(courseId)).toBeNull();
    expect((await store.readCourse(courseId))?.currentSyllabusRevisionId).toBe(target);
    expect(await store.listRevisions(courseId)).toEqual(["rev-1"]);
    expect((await service.getOverview(courseId)).current?.syllabusRevisionId).toBe(target);

    // 二次启动幂等：已闭合事件不再产生任何动作
    const again = await service.startupRecovery();
    expect(again.reconciled).toBe(0);
    expect(again.quarantined).toEqual([]);
  });

  it("标题丢失反例（v2）：draft 已删、course 标题与 current 均未更 → 恢复从 manifest.courseTitle 修复标题并补 completed", async () => {
    const { service, store, events } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语五十音", "rec-a2-gen");
    const target = "syl-aaaabbbbcccceeee";
    const requestHash = "a".repeat(64);
    const started = await craftStarted(events, courseId, "rec-a2-key", target, requestHash);
    const identity = { eventId: started.id, key: "rec-a2-key", requestHash, targetSyllabusRevisionId: target };
    // 微调后的新标题只存在于激活意图中（draft.title）——模拟“删 draft 后、存标题前”崩溃：
    // 直接以新标题写包，然后把 draft 删掉、course.json 留旧标题与 null current
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null, "日语入门·微调后新标题");
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });
    await store.deleteDraft(courseId);
    const stale = await store.readCourse(courseId);
    expect(stale?.title).not.toBe("日语入门·微调后新标题"); // 旧标题仍在 course.json（标题丢失窗口成立）

    await service.startupRecovery();
    const record = await store.readCourse(courseId);
    expect(record?.title).toBe("日语入门·微调后新标题"); // 从不可变 manifest.courseTitle 恢复
    expect(record?.currentSyllabusRevisionId).toBe(target);
    expect((await events.latestTerminal("rec-a2-key"))?.phase).toBe("completed");
    expect((await service.getOverview(courseId)).title).toBe("日语入门·微调后新标题");
  });

  it("窗口 B：只写了孤儿 rev-1、指针未动 → 隔离孤儿包 + 写 aborted，draft 保留", async () => {
    const { service, store, events, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语五十音", "rec-b-gen");
    const target = "syl-1111222233334444";
    const started = await craftStarted(events, courseId, "rec-b-key", target);
    const identity = { eventId: started.id, key: "rec-b-key", requestHash: "a".repeat(64), targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null, "日语入门");
    // 不写 current.json（durable mutation 未完成）

    await service.startupRecovery();
    expect((await events.latestTerminal("rec-b-key"))?.phase).toBe("aborted");
    expect(await store.listRevisions(courseId)).toEqual([]);
    expect(await store.readDraft(courseId)).not.toBeNull();
    expect((await store.readCurrentPointer(courseId)).syllabusRevisionId).toBeNull();
    expect(await readdir(quarantineRoot)).toContain(`${courseId}-rev-1`);
  });

  it("§15 反例：current 指向 target 但 activation 身份不同（eventId/key/requestHash）→ 保持 started（不补 completed、不隔离）", async () => {
    const { service, store, events } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-c-gen");
    const target = "syl-aaaa0000bbbb1111";
    await craftStarted(events, courseId, "rec-c-key", target);
    const otherIdentity = { eventId: "evt-other-1", key: "rec-c-other", requestHash: "b".repeat(64), targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, otherIdentity, null, "日语入门");
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: otherIdentity });

    await service.startupRecovery();
    expect(await events.latestTerminal("rec-c-key")).toBeNull();
    expect((await events.startedEvents()).some((e) => e.key === "rec-c-key")).toBe(true);
    expect(await store.listRevisions(courseId)).toEqual(["rev-1"]); // 未隔离
  });

  it("身份闭合反例（v2）：manifest 顶层 syllabusRevisionId 与事件 target 不同 → 保持 started，不补 completed", async () => {
    const { service, store, events } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-c2-gen");
    const target = "syl-aaaa0000bbbb2222";
    const requestHash = "a".repeat(64);
    const started = await craftStarted(events, courseId, "rec-c2-key", target, requestHash);
    const identity = { eventId: started.id, key: "rec-c2-key", requestHash, targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null, "日语入门");
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });

    // 篡改 manifest 顶层 syllabusRevisionId（activation 块保持一致）→ 全字段核对不通过
    const manifestPath = join(store.syllabusRoot, courseId, "rev-1", "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
    manifest.syllabusRevisionId = "syl-tampered000001";
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

    await service.startupRecovery();
    expect(await events.latestTerminal("rec-c2-key")).toBeNull(); // 不补 completed
    expect(await store.readDraft(courseId)).not.toBeNull(); // 不删 draft
    expect(await store.listRevisions(courseId)).toEqual(["rev-1"]); // 指针所指包不隔离
  });

  it("身份闭合反例（v2）：包的 activation.key 有 completed 事件但 eventId 不同 → 孤儿 sweep 隔离", async () => {
    const { service, store, events, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-c3-gen");
    // 同 key 的另一次合法激活已经 completed（eventId 不同）
    const otherTarget = "syl-bbbb0000cccc3333";
    const otherStarted = await craftStarted(events, courseId, "rec-c3-key", otherTarget, "e".repeat(64));
    await events.appendTerminal(otherStarted, "completed", { syllabusRevisionId: otherTarget, revisionNumber: 9 });
    // 遗留 rev 包冒用同 key，但 eventId 是另一个 → sweep 必须按孤儿隔离
    const ghostIdentity = { eventId: "evt-ghost-other", key: "rec-c3-key", requestHash: "e".repeat(64), targetSyllabusRevisionId: "syl-bbbb0000cccc4444" };
    await store.writeRevisionPackage(courseId, "rev-1", content, ghostIdentity, null, "日语入门");

    const { quarantined } = await service.startupRecovery();
    expect(await store.listRevisions(courseId)).toEqual([]);
    expect(await readdir(quarantineRoot)).toContain(`${courseId}-rev-1`);
    expect(quarantined).toContain(`${courseId}-rev-1`);
  });

  it("完整性失败（content.json 字节被改、sha 与 manifest 不符）→ 保持 started；指针所指包不被隔离，交运维裁决", async () => {
    const { service, store, events, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-d-gen");
    const target = "syl-cccceeee00002222";
    const started = await craftStarted(events, courseId, "rec-d-key", target);
    const identity = { eventId: started.id, key: "rec-d-key", requestHash: "a".repeat(64), targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null, "日语入门");
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });
    await writeFile(join(store.syllabusRoot, courseId, "rev-1", "content.json"), JSON.stringify({ ...content, description: "篡改" }), "utf8");

    await service.startupRecovery();
    expect(await events.latestTerminal("rec-d-key")).toBeNull(); // 不补 completed
    expect(await store.readDraft(courseId)).not.toBeNull(); // 不删 draft
    expect(await store.listRevisions(courseId)).toEqual(["rev-1"]); // 指针所指包永不隔离（sweep 规则），留在原地交运维
    const quarantined = await readdir(quarantineRoot).catch(() => [] as string[]);
    expect(quarantined).not.toContain(`${courseId}-rev-1`);
  });

  it("skip-guard：startupRecovery 忽略 authoring 事件（create/publish），不写 terminal", async () => {
    const { service, events } = await makeService();
    await events.appendStarted({ key: "auth-create-1", courseId: "cwhatever", action: "create", requestHash: "c".repeat(64) });
    await events.appendStarted({ key: "auth-publish-1", courseId: "cwhatever", action: "publish", requestHash: "c".repeat(64) });

    const { reconciled } = await service.startupRecovery();
    expect(reconciled).toBe(0);
    expect(await events.latestTerminal("auth-create-1")).toBeNull();
    expect(await events.latestTerminal("auth-publish-1")).toBeNull();
    const started = await events.startedEvents();
    expect(started.filter((e) => e.key === "auth-create-1" || e.key === "auth-publish-1")).toHaveLength(2);
  });

  it("孤儿 sweep：无 started 事件且 activation 无 completed 的遗留 rev 包也被隔离；残留 .activating-* 被清理", async () => {
    const { service, store, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-f-gen");
    const ghost = { eventId: "evt-ghost-1", key: "ghost-1", requestHash: "d".repeat(64), targetSyllabusRevisionId: "syl-0000abcdeeeeffff" };
    await store.writeRevisionPackage(courseId, "rev-1", content, ghost, null, "日语入门");
    // 事件日志中完全没有这条 key；另留一个崩溃 temp 残留
    await mkdir(join(store.syllabusRoot, courseId, ".activating-evt-ghost-2"), { recursive: true });

    const { quarantined } = await service.startupRecovery();
    expect(await store.listRevisions(courseId)).toEqual([]);
    expect(await readdir(quarantineRoot)).toContain(`${courseId}-rev-1`);
    expect(quarantined).toContain(`${courseId}-rev-1`);
    const residue = (await readdir(join(store.syllabusRoot, courseId))).filter((name) => name.startsWith(".activating-"));
    expect(residue).toEqual([]);
  });

  it("runSyllabusIntegrity：正常激活 ok；篡改 content 报 sha256 错误", async () => {
    const { service, store } = await makeService();
    const a = await service.generateOutline({ userBrief: "我想学日语" }, "rec-g-gen-a");
    await service.activate(a.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "rec-g-act-a");
    const b = await generateContent(service, "我想学英语", "rec-g-gen-b");
    const identity = { eventId: "evt-g-1", key: "rec-g-ghost", requestHash: "e".repeat(64), targetSyllabusRevisionId: "syl-2222333344445555" };
    await store.writeRevisionPackage(b.courseId, "rev-1", b.content, identity, null, "英语入门");
    await store.writeCurrentPointer(b.courseId, { syllabusRevisionId: identity.targetSyllabusRevisionId, revisionNumber: 1, activation: identity });
    await writeFile(join(store.syllabusRoot, b.courseId, "rev-1", "content.json"), JSON.stringify({ ...b.content, description: "篡改" }), "utf8");

    const result = await service.runSyllabusIntegrity();
    const aRow = result.courses.find((c) => c.courseId === a.courseId)!;
    const bRow = result.courses.find((c) => c.courseId === b.courseId)!;
    expect(aRow.ok).toBe(true);
    expect(bRow.ok).toBe(false);
    expect(bRow.errors.some((e) => e.includes("sha256"))).toBe(true);
  });
});
