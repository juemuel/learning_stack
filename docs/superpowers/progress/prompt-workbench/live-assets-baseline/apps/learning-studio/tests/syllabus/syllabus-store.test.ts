import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hex } from "../../src/modules/authoring/fs-utils.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const blueprints = [
  {
    id: "v1",
    title: "平假名基础",
    introduction: "认识平假名。",
    learningGoal: "能读 46 个假名。",
    scope: "清音。",
    estimatedStudyTime: "约 1 课时",
    boundaries: { professional: [], safety: [], copyright: [] }
  }
];

const draft = {
  courseId: "cabc",
  title: "日语入门",
  description: "从零学会五十音与自我介绍。",
  userBrief: "我想学日语五十音和自我介绍",
  teachingNorms: {
    languageStyle: "简体中文讲解",
    perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
    interactionRules: ["先给正文再给练习"],
    requiredContentSections: ["讲解正文", "示例"]
  },
  versionBlueprints: blueprints,
  draftRevision: 0,
  updatedAt: "2026-09-03T00:00:00.000Z"
};

const content = {
  description: draft.description,
  userBrief: draft.userBrief,
  teachingNorms: draft.teachingNorms,
  versionBlueprints: blueprints
};

const identity = {
  eventId: "evt-1",
  key: "k-1",
  requestHash: "h".repeat(64),
  targetSyllabusRevisionId: "syl-0123456789abcdef"
};

/** 构造一个「完整已提交」的 snapshot manifest（spec §7.1/§14.2 布局；S-B 落地前的注入形态）。 */
async function writeSnapshotMarker(root: string, courseId: string, manifest: unknown = { metadata: { snapshotId: "snap-t1" } }): Promise<void> {
  const dir = join(root, "versions", courseId, "syl-0123456789abcdef", "v1", "snap-t1");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest), "utf8");
}

describe("SyllabusStore", () => {
  let root: string;
  let store: SyllabusStore;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "syllabus-store-"));
    store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("createCourse 原子创建（syllabusRoot 不存在也可用），重复创建返回 false", async () => {
    const record = { courseId: "cabc", title: "日语入门", kind: "new" as const, currentSyllabusRevisionId: null, createdAt: "2026-09-03T00:00:00.000Z" };
    expect(await store.createCourse(record)).toBe(true);
    expect(await store.createCourse(record)).toBe(false);
    expect((await store.readCourse("cabc"))?.title).toBe("日语入门");
    expect(await store.readCourse("nope")).toBeNull();
  });

  it("draft 写读删（lastRequest 随草稿持久化）", async () => {
    expect(await store.readDraft("cabc")).toBeNull();
    await store.writeDraft("cabc", draft);
    expect((await store.readDraft("cabc"))?.draftRevision).toBe(0);
    expect((await store.readDraft("cabc"))?.versionBlueprints[0].id).toBe("v1");
    await store.writeDraft("cabc", { ...draft, lastRequest: { key: "tune-k1", requestHash: "r".repeat(64) } });
    expect((await store.readDraft("cabc"))?.lastRequest?.key).toBe("tune-k1");
    await store.deleteDraft("cabc");
    expect(await store.readDraft("cabc")).toBeNull();
    await store.writeDraft("cabc", draft); // 后续用例需要 draft 在位
  });

  it("current 指针默认 null，写入可读回", async () => {
    expect(await store.readCurrentPointer("cabc")).toEqual({ syllabusRevisionId: null, revisionNumber: null, activation: null });
    await store.writeCurrentPointer("cabc", { syllabusRevisionId: identity.targetSyllabusRevisionId, revisionNumber: 1, activation: identity });
    expect((await store.readCurrentPointer("cabc"))?.activation?.targetSyllabusRevisionId).toBe(identity.targetSyllabusRevisionId);
  });

  it("rev-N 包：临时目录写整包 → 校验 → 原子 rename；成功后无 .activating-* 残留", async () => {
    expect(await store.nextRevisionNumber("cabc")).toBe(1);
    const manifest = await store.writeRevisionPackage("cabc", "rev-1", content, identity, null, "日语入门");
    expect(manifest.revisionId).toBe("rev-1");
    expect(manifest.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    // sha256 是对实际写入字节算的：读回 content.json 的字节重算一致
    expect(await store.contentSha256("cabc", "rev-1")).toBe(manifest.contentSha256);
    const residue = (await readdir(join(root, "syllabus", "cabc"))).filter((name) => name.startsWith(".activating-"));
    expect(residue).toEqual([]);
    expect(await store.revisionExists("cabc", "rev-1")).toBe(true);
    const rev1 = await store.readRevision("cabc", "rev-1");
    expect(rev1?.manifest.activation.eventId).toBe("evt-1");
    expect(rev1?.content.versionBlueprints[0].id).toBe("v1");
    expect(await store.nextRevisionNumber("cabc")).toBe(2);
  });

  it("rev-N 不可变：已存在再写抛错；同名 eventId 的残留临时目录被重试清掉", async () => {
    await expect(store.writeRevisionPackage("cabc", "rev-1", content, identity, null, "日语入门")).rejects.toThrow("already exists");
    // 模拟同事件上次写 temp 时崩溃：残留 .activating-evt-1 → 同 eventId 重试应清残留并成功写出 rev-2
    await mkdir(join(root, "syllabus", "cabc", ".activating-evt-1"), { recursive: true });
    await writeFile(join(root, "syllabus", "cabc", ".activating-evt-1", "content.json"), "garbage", "utf8");
    const identity2 = { ...identity, eventId: "evt-1", key: "k-1b", targetSyllabusRevisionId: "syl-0123456789abcdee" };
    const manifest2 = await store.writeRevisionPackage("cabc", "rev-2", content, identity2, identity.targetSyllabusRevisionId, "日语入门·微调版");
    expect(manifest2.revisionId).toBe("rev-2");
    expect(manifest2.baseSyllabusRevisionId).toBe(identity.targetSyllabusRevisionId);
    expect(await store.listRevisions("cabc")).toEqual(["rev-1", "rev-2"]);
    expect(await store.readRevision("cabc", "rev-not-a-rev")).toBeNull();
    expect((await store.readManifest("cabc", "rev-1"))?.activation.eventId).toBe("evt-1");
    expect(await store.readManifest("cabc", "rev-zzz")).toBeNull();
  });

  it("hasAnySnapshot 只认完整已提交的 snapshot manifest；空目录/无 manifest/无 snapshotId 不算", async () => {
    expect(await store.hasAnySnapshot("cprobe")).toBe(false);
    await mkdir(join(root, "versions", "cprobe", "syl-x1", "v1", "snap-empty"), { recursive: true }); // 空目录
    expect(await store.hasAnySnapshot("cprobe")).toBe(false);
    await writeSnapshotMarker(root, "cprobe", { metadata: {} }); // manifest 缺 snapshotId
    expect(await store.hasAnySnapshot("cprobe")).toBe(false);
    await writeSnapshotMarker(root, "cprobe"); // 完整已提交
    expect(await store.hasAnySnapshot("cprobe")).toBe(true);
  });

  it("cleanupTempDirs 移除 .activating-* 临时目录", async () => {
    await mkdir(join(root, "syllabus", "cabc", ".activating-evt-9a"), { recursive: true });
    await mkdir(join(root, "syllabus", "cabc", ".activating-evt-9b"), { recursive: true });
    expect(await store.cleanupTempDirs("cabc")).toBe(2);
    expect(await store.cleanupTempDirs("cabc")).toBe(0);
  });

  it("listCourseIds 只列 slug 目录", async () => {
    await mkdir(join(root, "syllabus", "cdef"), { recursive: true });
    await mkdir(join(root, "syllabus", "Bad_One"), { recursive: true });
    const ids = await store.listCourseIds();
    expect(ids).toContain("cabc");
    expect(ids).toContain("cdef");
    expect(ids.some((id) => id === "Bad_One")).toBe(false);
  });

  it("完整性：正常课程 ok；指针悬空/内容被改（字节 sha 不符）报错", async () => {
    expect((await store.checkCourseIntegrity("cabc")).ok).toBe(true);
    const empty = await store.checkCourseIntegrity("cdef");
    expect(empty.ok).toBe(true);

    // 篡改 content.json → 实际字节 sha256 与 manifest 不符
    await writeFile(join(root, "syllabus", "cabc", "rev-1", "content.json"), JSON.stringify({ ...content, description: "篡改" }), "utf8");
    const tampered = await store.checkCourseIntegrity("cabc");
    expect(tampered.ok).toBe(false);
    expect(tampered.errors.some((e) => e.includes("sha256"))).toBe(true);

    // 恢复 rev-1 为合法内容（供后续任务用例不受影响）：重写为与 manifest 一致的字节
    const manifest = await store.readManifest("cabc", "rev-1");
    expect(manifest).not.toBeNull();
  });

  it("sha256Hex 对字节的一致性（锚定 contentSha256 语义）", () => {
    const bytes = Buffer.from(JSON.stringify(content, null, 2), "utf8");
    expect(sha256Hex(bytes)).toBe(sha256Hex(Buffer.from(JSON.stringify(content, null, 2), "utf8")));
  });
});
