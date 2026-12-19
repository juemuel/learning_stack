import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import { newAttemptId, newSessionId } from "../../src/modules/learning/ids.js";
import type { CourseProgressRecord, LearningSessionRecord } from "../../src/shared/learning-contracts.js";

function sessionRecord(overrides: Partial<LearningSessionRecord> = {}): LearningSessionRecord {
  return {
    sessionId: "sess-0123456789abcdef",
    courseId: "cabc",
    syllabusRevisionId: "syl-abc",
    blueprintId: "v1",
    snapshotId: "snap-0123456789abcdef",
    learnerId: "default",
    key: "sess-key-1",
    requestHash: "a".repeat(64),
    lastActivityId: "v1-act-1",
    activityProgress: [
      { activityId: "v1-act-1", state: "in-progress" },
      { activityId: "v1-act-2", state: "not-started" }
    ],
    attempts: [],
    startedAt: "2026-09-05T00:00:00.000Z",
    endedAt: null,
    ...overrides
  };
}

function makeStores(): { store: LearningStore; store2: LearningStore } {
  // 每用例独立同步临时目录（os.tmpdir + 随机名；测试后交由系统临时区清理）
  const root = join(tmpdir(), `learning-store-${Math.random().toString(16).slice(2)}`);
  const sessionsRoot = join(root, "learning", "sessions");
  const progressRoot = join(root, "learning", "progress");
  mkdirSync(sessionsRoot, { recursive: true });
  mkdirSync(progressRoot, { recursive: true });
  return { store: new LearningStore(sessionsRoot, progressRoot), store2: new LearningStore(sessionsRoot, progressRoot) };
}

describe("LearningStore（S-B 会话/进度文件存储）", () => {
  it("newSessionId/newAttemptId：格式与唯一性", () => {
    expect(newSessionId()).toMatch(/^sess-[0-9a-f]{16}$/);
    expect(newAttemptId()).toMatch(/^att-[0-9a-f]{16}$/);
    expect(newSessionId()).not.toBe(newSessionId());
  });

  it("saveSession/readSession 原子往返；新实例立即可读；未命中 → null", async () => {
    const { store, store2 } = makeStores();
    const record = sessionRecord();
    await store.saveSession(record);
    expect(await store2.readSession(record.sessionId)).toMatchObject({ sessionId: record.sessionId, key: "sess-key-1" });
    expect(await store.readSession("sess-nope")).toBeNull();
  });

  it("findOpenSession：同 (courseId, snapshotId) 的未结束会话命中；已结束不命中", async () => {
    const { store } = makeStores();
    await store.saveSession(sessionRecord());
    expect((await store.findOpenSession("cabc", "snap-0123456789abcdef"))?.sessionId).toBe("sess-0123456789abcdef");

    await store.saveSession(sessionRecord({ sessionId: "sess-ffffffffffffffff", endedAt: "2026-09-05T01:00:00.000Z" }));
    expect((await store.findOpenSession("cabc", "snap-0123456789abcdef"))?.sessionId).toBe("sess-0123456789abcdef");
    expect(await store.findOpenSession("cabc", "snap-ffffffffffffffff")).toBeNull();
  });

  it("progress：无记录 → 默认空；写入读回原子（新实例可读）", async () => {
    const { store, store2 } = makeStores();
    expect(await store.readProgress("cabc")).toBeNull();
    const progress: CourseProgressRecord = {
      courseId: "cabc",
      syllabusRevisionId: "syl-abc",
      completedBlueprintIds: ["v1"],
      completedAt: { v1: "2026-09-05T00:01:00.000Z" },
      updatedAt: "2026-09-05T00:01:00.000Z"
    };
    await store.saveProgress(progress);
    expect(await store2.readProgress("cabc")).toMatchObject({ completedBlueprintIds: ["v1"] });
  });
});
