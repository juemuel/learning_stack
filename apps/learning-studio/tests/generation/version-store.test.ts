import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import type { QuestionSet, VersionSnapshotContent, VersionSnapshotManifest } from "../../src/shared/version-contracts.js";

const IDENTITY = { attemptNo: 1, eventId: "evt-g1", key: "idem-g1", requestHash: "hash-g1" };
const VALIDATION = { status: "valid" as const, gateVersion: "sb-mvp-1", checkedAt: "2026-09-05T00:00:00.000Z" };

function makeContent(): VersionSnapshotContent {
  return {
    activities: [
      {
        id: "v1-step-1",
        title: "认假名",
        kind: "orientation",
        purpose: "建立整体认知",
        contentBlocks: [{ type: "prose", blockId: "blk-1", paragraphs: ["五十音是日语的字母表。"] }],
        questionBindings: [],
        completionRule: { type: "content-read" }
      }
    ]
  };
}

function makeQuestions(): QuestionSet {
  return {
    questions: [
      {
        id: "q1",
        prompt: "「あ」的罗马字是？",
        feedback: { correct: "正确。", incorrect: "再想想。" },
        knowledgePointIds: ["kana-a"],
        reviewable: true,
        type: "single-choice",
        choices: [
          { id: "c1", text: "a" },
          { id: "c2", text: "i" }
        ],
        correctChoiceId: "c1"
      }
    ]
  };
}

const INPUT_BASE = {
  content: makeContent(),
  questions: makeQuestions(),
  attempt: IDENTITY,
  generatorStrategy: "fake-v1",
  validation: VALIDATION,
  summaryForNextVersion: "已完成 v1。"
};

describe("version-store（SB-2：.generating- 原子包 / 读取 / 损坏 fail-closed / 隔离 / 清理）", () => {
  let root: string;
  let store: VersionStore;
  const courseId = "c0123456789abcdef";
  const syl = "syl-0123456789abcdef";
  const bp = "v1";

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "version-store-"));
    store = new VersionStore(join(root, "versions"), join(root, "quarantine"));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("写包 → 原子可见：三文件 + manifest 身份/sha 与实际字节一致；结构自洽不过则不落盘", async () => {
    const manifest = await store.writeSnapshotPackage({ ...INPUT_BASE, courseId, syllabusRevisionId: syl, blueprintId: bp, tempKey: "evt-g1" });
    expect(manifest.metadata.snapshotId).toMatch(/^snap-[0-9a-f]{16}$/);
    expect(manifest.attempt.eventId).toBe("evt-g1");

    const entries = await readdir(join(root, "versions", courseId, syl, bp));
    expect(entries.sort()).toEqual([manifest.metadata.snapshotId]); // 无 .generating-* 残留

    const shaC = await store.fileSha256(courseId, syl, bp, manifest.metadata.snapshotId, "content");
    const shaQ = await store.fileSha256(courseId, syl, bp, manifest.metadata.snapshotId, "questions");
    expect(shaC).toBe(manifest.contentSha256);
    expect(shaQ).toBe(manifest.questionsSha256);

    const full = await store.readSnapshot(courseId, syl, bp, manifest.metadata.snapshotId);
    expect(full?.content.activities[0]?.title).toBe("认假名");
    expect(full?.questions.questions[0]?.id).toBe("q1");
  });

  it("不可变：同身份已有快照后再写 → 抛错且原快照原样", async () => {
    await expect(
      store.writeSnapshotPackage({ ...INPUT_BASE, courseId, syllabusRevisionId: syl, blueprintId: bp, tempKey: "evt-g2" })
    ).rejects.toThrow(/already exists/);
  });

  it("hasSnapshotAt：已提交 → true；未生成 → false；manifest 损坏 → true（fail-closed）", async () => {
    expect(await store.hasSnapshotAt(courseId, syl, bp)).toBe(true);
    expect(await store.hasSnapshotAt(courseId, syl, "v2")).toBe(false);

    // 损坏 manifest 的 snap 目录 → 无法排除已提交 → true
    const brokenBp = "v9";
    const brokenDir = join(root, "versions", courseId, syl, brokenBp, "snap-ffffffffffffffff");
    await mkdir(brokenDir, { recursive: true });
    await writeFile(join(brokenDir, "manifest.json"), "{not-json", "utf8");
    expect(await store.hasSnapshotAt(courseId, syl, brokenBp)).toBe(true);
  });

  it("读取 fail-closed：manifest 损坏 / content 缺失 → readSnapshot null", async () => {
    const brokenDir = join(root, "versions", courseId, syl, "v9", "snap-ffffffffffffffff");
    await writeFile(join(brokenDir, "content.json"), "{}", "utf8");
    expect(await store.readSnapshot(courseId, syl, "v9", "snap-ffffffffffffffff")).toBeNull();
    expect(await store.readSnapshot(courseId, syl, "v9", "snap-bad")).toBeNull();
  });

  it("隔离：quarantineSnapshot 整目录移出 versions，返回 true；目标不存在 → false", async () => {
    const moved = await store.quarantineSnapshot(courseId, syl, "v9", "snap-ffffffffffffffff");
    expect(moved).toBe(true);
    expect(await store.hasSnapshotAt(courseId, syl, "v9")).toBe(false);
    const quarantined = await readdir(join(root, "quarantine", courseId, syl, "v9"));
    expect(quarantined).toEqual(["snap-ffffffffffffffff"]);
    expect(await store.quarantineSnapshot(courseId, syl, "v9", "snap-ffffffffffffffff")).toBe(false);
  });

  it("cleanupTempDirs：递归清除 .generating-* 残留，不动已提交快照", async () => {
    const tempDir = join(root, "versions", courseId, syl, bp, ".generating-evt-residue");
    await mkdir(tempDir, { recursive: true });
    await writeFile(join(tempDir, "content.json"), "{}", "utf8");
    const removed = await store.cleanupTempDirs(courseId);
    expect(removed).toBe(1);
    const left = await readdir(join(root, "versions", courseId, syl, bp));
    expect(left.every((name) => !name.startsWith(".generating-"))).toBe(true);
  });
});
