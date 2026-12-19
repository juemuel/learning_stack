import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ActivateSyllabusResult } from "../../src/shared/syllabus-contracts.js";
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
  const root = await mkdtemp(join(tmpdir(), "syllabus-act-"));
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
  return { service, store, events };
}

describe("SyllabusService.activate（事件化激活）", () => {
  it("全新课程：completed 事件 + 指针指向 target + draft 删除 + overview.current 生效 + 库行转 activated；无临时目录残留", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "act-gen-1");
    const result = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-1");
    const current = result.overview.current!;
    expect(current.syllabusRevisionId).toMatch(/^syl-[0-9a-f]{16}$/);
    expect(current.revisionNumber).toBe(1);
    expect(current.baseSyllabusRevisionId).toBeNull();
    expect(result.overview.draft).toBeNull();
    expect(result.overview.expectedCurrentSyllabusRevisionId).toBe(current.syllabusRevisionId);
    expect(result.overview.locked).toBe(true); // 冻结语义（2026-09-24）：激活即锁定（查 current）
    expect(current.content.userBrief).toBe(gen.draft.userBrief);
    expect(current.content.versionBlueprints).toHaveLength(3);

    expect((await events.latestTerminal("act-key-1"))?.phase).toBe("completed");
    expect(await store.readDraft(gen.courseId)).toBeNull();
    expect((await store.readCourse(gen.courseId))?.currentSyllabusRevisionId).toBe(current.syllabusRevisionId);
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]);
    expect((await service.listAiCourses())[0]).toMatchObject({ state: "activated", currentSyllabusRevisionId: current.syllabusRevisionId });
  });

  it("过期令牌（expectedCurrent 与指针不一致）→ SYLLABUS_CHANGED（且无事件副作用）", async () => {
    const { service, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-2");
    await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-2");
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-2b")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" }); // 冻结（2026-09-24）：旧 token 统一 SYLLABUS_LOCKED
    expect((await events.startedEvents()).filter((e) => e.key === "act-key-2b")).toHaveLength(0); // 冻结先于 appendStarted 拦下
  });

  it("同 key 同 body 重放 → 幂等返回（不新增修订，即使令牌已过期也不 409）", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-3");
    const first = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-3");
    expect(first.overview.current?.revisionNumber).toBe(1);
    const replay = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-3");
    expect(replay.overview.current?.syllabusRevisionId).toBe(first.overview.current!.syllabusRevisionId);
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]);
  });

  it("重放返回**原激活结果**（2026-09-24 冻结重写：二次激活不可达，重放在冻结下仍返回原 rev）", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语五十音" }, "act-gen-3b");
    const a = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-3b");
    const syl1 = a.overview.current!.syllabusRevisionId;
    // 冻结：不同 key 的二次激活（含 fork 路径）统一 SYLLABUS_LOCKED
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: syl1, expectedDraftRevision: 1 }, "act-key-3c")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });

    // key A 的重放（响应丢失重试）：completed 事件命中 → 返回原 rev-1，不受冻结影响
    const replayA = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-3b");
    expect(replayA.overview.current?.revisionNumber).toBe(1);
    expect(replayA.overview.current?.syllabusRevisionId).toBe(syl1);
    expect(replayA.overview.expectedCurrentSyllabusRevisionId).toBe(syl1);
    expect(replayA.overview.draft).toBeNull();
    // 磁盘状态不受重放影响
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]);
    expect((await store.readCurrentPointer(gen.courseId)).revisionNumber).toBe(1);
  });

  it("重放标题取原修订 manifest.courseTitle（v2 复审收口）：rev-1/rev-2 标题不同时，重放旧 key 不返回当前标题", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语五十音" }, "act-gen-3d");
    const courseId = gen.courseId;
    const body = { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 };
    const requestHash = createHash("sha256").update(JSON.stringify({ courseId, body })).digest("hex");
    const target = "syl-abc123def4567890";

    // 手工构造：rev-1（标题 T1，key A 已 completed）+ rev-2（标题 T2，当前指针）+ course.json 标题 = T2
    const content = {
      description: gen.draft.description,
      userBrief: gen.draft.userBrief ?? "",
      teachingNorms: gen.draft.teachingNorms,
      versionBlueprints: gen.draft.versionBlueprints
    };
    const started = await events.appendStarted({ key: "act-key-old", courseId, action: "syllabus-activate", requestHash, targetSyllabusRevisionId: target });
    const identity1 = { eventId: started.id, key: "act-key-old", requestHash, targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity1, null, "旧标题 T1");
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity1 });
    await events.appendTerminal(started, "completed", { syllabusRevisionId: target, revisionNumber: 1 });

    const target2 = "syl-abc123def4567891";
    const identity2 = { eventId: "evt-second", key: "act-key-new", requestHash: "b".repeat(64), targetSyllabusRevisionId: target2 };
    await store.writeRevisionPackage(courseId, "rev-2", content, identity2, target, "新标题 T2");
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target2, revisionNumber: 2, activation: identity2 });
    await store.deleteDraft(courseId);
    const record = await store.readCourse(courseId);
    await store.saveCourse({ ...record!, title: "新标题 T2", currentSyllabusRevisionId: target2 });

    // 重放 key A：返回 rev-1 + 旧标题 T1（不是 course.json 当前的 T2）
    const replay = await service.activate(courseId, body, "act-key-old");
    expect(replay.overview.current?.revisionNumber).toBe(1);
    expect(replay.overview.current?.syllabusRevisionId).toBe(target);
    expect(replay.overview.title).toBe("旧标题 T1");
    expect(replay.overview.expectedCurrentSyllabusRevisionId).toBe(target);
  });

  it("同 key 复用为不同请求体 → IDEMPOTENCY_KEY_REUSED", async () => {
    const { service } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-4");
    await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-4");
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: "syl-0000000000000000", expectedDraftRevision: 0 }, "act-key-4")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("锁定统一查 current（2026-09-24）：无 current 的注入快照不触发锁定；激活后再激活被冻结拒绝", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-5");
    // 无 current + 注入快照（自然流程不可达的状态）：locked 口径不再查快照
    const snapDir = join(store.versionsRoot, gen.courseId, "syl-0123456789abcdef", "v1", "snap-t1");
    await mkdir(snapDir, { recursive: true });
    await writeFile(join(snapDir, "manifest.json"), JSON.stringify({ metadata: { snapshotId: "snap-t1" } }), "utf8");
    expect((await service.getOverview(gen.courseId)).locked).toBe(false);

    // 激活成功（冻结前）→ 再激活（不同 key）被冻结拒绝；无新事件副作用
    await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-5");
    const startedCount = (await events.startedEvents()).length;
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-5b")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
    expect((await events.startedEvents()).length).toBe(startedCount);
  });

  it("激活后不可 fork 重激活（2026-09-24 冻结，supersede spec §5.6）：微调与再激活均 SYLLABUS_LOCKED", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "act-gen-6");
    const first = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-6");
    const syl1 = first.overview.current!.syllabusRevisionId;
    await expect(
      service.fineTune(gen.courseId, { feedback: "请增加复习环节", expectedDraftRevision: 0 }, "tune-key-6")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: syl1, expectedDraftRevision: 0 }, "act-key-6b")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]); // 历史唯一，无 rev-2
  });

  it("未知课程 → COURSE_NOT_FOUND", async () => {
    const { service } = await makeService();
    await expect(
      service.activate("cnope", { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-7")
    ).rejects.toMatchObject({ status: 404, code: "COURSE_NOT_FOUND" });
  });
});

describe("SyllabusService.activate 并发（课程级锁，v2 修订）", () => {
  it("同课程、不同 key、并发 activate → 恰好一个成功，另一个 SYLLABUS_CHANGED；最终恰好一个 current 与一个 rev 包", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "conc-gen-1");
    const results = await Promise.allSettled([
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-a"),
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-b")
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<ActivateSyllabusResult>[];
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    // 冻结语义（2026-09-24）：胜者提交 current 后，败者撞冻结（旧口径为 SYLLABUS_CHANGED）
    expect(rejected[0].reason).toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });

    const winner = fulfilled[0].value;
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]); // 恰好一个 rev 包
    const pointer = await store.readCurrentPointer(gen.courseId); // 恰好一个 current
    expect(pointer.syllabusRevisionId).toBe(winner.overview.current!.syllabusRevisionId);
    // 败者在 appendStarted 之前被乐观令牌拦下：胜者的 started（已闭合）+ 败者的（从未写入）= 恰好一条 started
    const started = (await events.readAll()).filter((e) => e.action === "syllabus-activate" && e.phase === "started");
    expect(started).toHaveLength(1);
    expect(["conc-act-a", "conc-act-b"]).toContain(started[0].key);
  });

  it("同 key 并发重放 → 两次都成功且同一 syl id；最终恰好一个 rev-1", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "conc-gen-2");
    const [a, b] = await Promise.all([
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-c"),
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-c")
    ]);
    expect(a.overview.current?.syllabusRevisionId).toBe(b.overview.current?.syllabusRevisionId);
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]);
  });
});

describe("Contract 绑定贯穿 draft → 激活包（Task 4：大纲绑定 ApprovedContract）", () => {
  const CONTRACT_REVISION_ID = "ctr-0123456789abcdef";

  async function makeBoundDraft(service: SyllabusService, store: SyllabusStore, courseId: string, contractRevisionId: string) {
    void service;
    const outline = await new FakeOutlineGenerator().generate({ userBrief: "我想学日语", base: null });
    await store.createCourse({ courseId, title: outline.title, kind: "new", currentSyllabusRevisionId: null, createdAt: new Date().toISOString() });
    await store.writeDraft(courseId, {
      courseId,
      title: outline.title,
      description: outline.description,
      teachingNorms: outline.teachingNorms,
      versionBlueprints: outline.versionBlueprints,
      userBrief: "我想学日语",
      draftRevision: 0,
      updatedAt: new Date().toISOString(),
      contractRevisionId
    });
    return courseId;
  }

  it("草稿携带 contractRevisionId 时：激活包 content 与 manifest 记录同一 id；读取保持一致", async () => {
    const { service, store } = await makeService();
    const courseId = await makeBoundDraft(service, store, "ccontractbind01", CONTRACT_REVISION_ID);

    await service.activate(courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "bind-key-1");
    const revision = await store.readRevision(courseId, "rev-1");
    expect(revision).not.toBeNull();
    expect(revision!.content.contractRevisionId).toBe(CONTRACT_REVISION_ID);
    expect(revision!.manifest.contractRevisionId).toBe(CONTRACT_REVISION_ID);
  });

  it("旧 revision 无该字段时可读（展示兼容）；manifest 与 content 均缺省", async () => {
    const { store } = await makeService();
    // 直接写一个无 contractRevisionId 的旧式激活包（历史数据形态）
    await store.writeRevisionPackage(
      "clegacyrev01",
      "rev-1",
      {
        description: "d",
        userBrief: "b",
        teachingNorms: {
          languageStyle: "简体中文",
          perInteractionLoad: { maxNewVocabulary: 5, maxGrammarPoints: 1 },
          interactionRules: [],
          requiredContentSections: ["讲解"]
        },
        versionBlueprints: [
          { id: "v1", title: "t", introduction: "i", learningGoal: "g", scope: "s", estimatedStudyTime: "1 小时", boundaries: { professional: [], safety: [], copyright: [] } }
        ]
      } as never,
      { eventId: "evt-legacy", key: "legacy-key", requestHash: "h".repeat(64), targetSyllabusRevisionId: "syl-legacy0000000001" },
      null,
      "旧课程"
    );
    const revision = await store.readRevision("clegacyrev01", "rev-1");
    expect(revision).not.toBeNull();
    expect(revision!.manifest.contractRevisionId).toBeUndefined();
    expect(revision!.content.contractRevisionId).toBeUndefined();
  });

  it("manifest 与 content 的 contractRevisionId 不一致 → 包读取 fail-closed", async () => {
    const { service, store, events } = await makeService();
    const courseId = await makeBoundDraft(service, store, "ctamper01", CONTRACT_REVISION_ID);
    await service.activate(courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "bind-key-2");

    // 篡改 manifest 中的 contractRevisionId → 与 content 不一致 → 读包失败
    const manifestPath = join(store.syllabusRoot, courseId, "rev-1", "manifest.json");
    const { readFile, writeFile } = await import("node:fs/promises");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { contractRevisionId: string };
    manifest.contractRevisionId = "ctr-fbbbbbbbbbbbbbbb";
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
    expect(await store.readRevision(courseId, "rev-1")).toBeNull();
    void events;
  });

  it("fineTune：草稿绑定 revision 仍为 current → 生成器收到该 approvedContract（不得替换教学规则）；绑定过期 → 409 CONTRACT_NOT_APPROVED", async () => {
    const root = await mkdtemp(join(tmpdir(), "syllabus-bind-"));
    tempRoots.push(root);
    const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
    const contractStore = new ContractStore(store.syllabusRoot);
    const capturing = new (await import("../../src/modules/syllabus/contract-generator.js")).FakeContractGenerator();

    const seenInputs: Array<{ approvedContract?: unknown }> = [];
    const outlineGenerator = {
      generate: async (input: { approvedContract?: unknown }) => {
        seenInputs.push(input);
        return new FakeOutlineGenerator().generate({ userBrief: "我想学日语", base: null, approvedContract: input.approvedContract as never });
      }
    };
    const { SyllabusService: Svc } = await import("../../src/modules/syllabus/syllabus-service.js");
    const service = new Svc({
      store,
      contractStore,
      contractGenerator: capturing,
      generator: outlineGenerator as never,
      events: new EventLog(join(root, "authoring", "events.jsonl")),
      lock: new CourseLock(),
      quarantineRoot: join(root, "quarantine")
    });

    // 直接构造已批准 contract revision + 绑定草稿
    const courseId = "cfinebind01";
    const draft = await capturing.generate({ courseId, draftRevision: 0, seed: { seed: "我想学日语", source: "user" } });
    await store.createCourse({ courseId, title: "日语", kind: "new", currentSyllabusRevisionId: null, createdAt: new Date().toISOString() });
    const manifest = await contractStore.writeRevisionPackage(
      courseId,
      "rev-1",
      { seed: draft.seed, draftRevision: 0, contract: draft.contract, assumptions: [], evidence: [], unresolved: [] },
      CONTRACT_REVISION_ID
    );
    await contractStore.writeCurrentPointer(courseId, manifest);
    await makeBoundDraft(service, store, courseId, CONTRACT_REVISION_ID);

    const overview = await service.fineTune(courseId, { feedback: "多一点练习", expectedDraftRevision: 0 }, "fine-key-1");
    expect(overview.draft?.draftRevision).toBe(1);
    expect(seenInputs.at(-1)!.approvedContract).toEqual(draft.contract);

    // 绑定过期：批准新 revision（rev-2）后微调旧绑定草稿 → 409
    const draft2 = await capturing.generate({ courseId, draftRevision: 1, seed: { seed: "我想学日语", source: "user" } });
    const manifest2 = await contractStore.writeRevisionPackage(
      courseId,
      "rev-2",
      { seed: draft2.seed, draftRevision: 1, contract: draft2.contract, assumptions: [], evidence: [], unresolved: [] },
      "ctr-9999999999999999"
    );
    await contractStore.writeCurrentPointer(courseId, manifest2);
    await expect(
      service.fineTune(courseId, { feedback: "再改", expectedDraftRevision: 1 }, "fine-key-2")
    ).rejects.toMatchObject({ status: 409, code: "CONTRACT_NOT_APPROVED" });
  });
});
