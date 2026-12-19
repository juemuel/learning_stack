import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  GenerationJobStore,
  isJobRetryable,
  type GenerationJobRecord
} from "../../src/modules/generation/job-store.js";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function makeStore(): Promise<{ store: GenerationJobStore; path: string }> {
  const root = await mkdtemp(join(tmpdir(), "job-store-"));
  tempRoots.push(root);
  const path = join(root, "authoring", "jobs.jsonl");
  return { store: new GenerationJobStore(path), path };
}

function createInput(jobId = "job-1") {
  return {
    jobId,
    courseId: "cabc",
    syllabusRevisionId: "syl-abc",
    blueprintId: "v1",
    key: `gen-key-${jobId}`,
    requestHash: "a".repeat(64)
  };
}

function lastAttempt(job: GenerationJobRecord) {
  return job.attempts[job.attempts.length - 1];
}

describe("GenerationJobStore（jobs.jsonl append-only + 状态机）", () => {
  it("create：queued + attempt 1（eventId 未定）；新实例立即读回（先落盘再 202）；重复 jobId 抛错", async () => {
    const { store, path } = await makeStore();
    const job = await store.create(createInput());
    expect(job.status).toBe("queued");
    expect(job.attempts).toHaveLength(1);
    expect(job.attempts[0]).toMatchObject({ attemptNo: 1, key: "gen-key-job-1", requestHash: "a".repeat(64), eventId: null });
    expect(job.snapshotId).toBeNull();

    // 无缓存的新实例从磁盘读回 ——「Job 记录先持久化再返回 202」的存储底座
    const reopened = new GenerationJobStore(path);
    expect((await reopened.get("job-1"))?.status).toBe("queued");

    await expect(store.create(createInput("job-1"))).rejects.toThrow(/already exists/);
  });

  it("markRunning：queued→running，回填 eventId/startedAt；succeeded 终态后任何迁移抛错", async () => {
    const { store } = await makeStore();
    await store.create(createInput());
    const running = await store.markRunning("job-1", { attemptNo: 1, eventId: "evt-1" });
    expect(running.status).toBe("running");
    expect(lastAttempt(running)).toMatchObject({ eventId: "evt-1" });
    expect(lastAttempt(running).startedAt).not.toBeNull();

    const done = await store.markSucceeded("job-1", { attemptNo: 1, snapshotId: "snap-abc" });
    expect(done.status).toBe("succeeded");
    expect(done.snapshotId).toBe("snap-abc");
    expect(lastAttempt(done).finishedAt).not.toBeNull();

    await expect(store.markRunning("job-1", { attemptNo: 1, eventId: "evt-2" })).rejects.toThrow(/invalid transition/);
    await expect(store.requeue("job-1", { key: "retry-key", requestHash: "b".repeat(64) })).rejects.toThrow(/invalid transition/);
  });

  it("markFailed + isJobRetryable：AI_UNAVAILABLE 可重试；SYLLABUS_CHANGED 不可重试", async () => {
    const { store } = await makeStore();
    await store.create(createInput("job-a"));
    await store.markRunning("job-a", { attemptNo: 1, eventId: "evt-a" });
    const failed = await store.markFailed("job-a", { attemptNo: 1, errorCode: "AI_UNAVAILABLE" });
    expect(failed.status).toBe("failed");
    expect(lastAttempt(failed).errorCode).toBe("AI_UNAVAILABLE");
    expect(isJobRetryable(failed)).toBe(true);

    await store.create(createInput("job-b"));
    await store.markRunning("job-b", { attemptNo: 1, eventId: "evt-b" });
    const locked = await store.markFailed("job-b", { attemptNo: 1, errorCode: "SYLLABUS_CHANGED" });
    expect(isJobRetryable(locked)).toBe(false);
  });

  it("requeue：failed(retryable)→queued 并追加 attempt 2（retry 自有 key、eventId 未定）；非重试/非法迁移抛错", async () => {
    const { store } = await makeStore();
    await store.create(createInput());
    await store.markRunning("job-1", { attemptNo: 1, eventId: "evt-1" });
    await store.markFailed("job-1", { attemptNo: 1, errorCode: "SCHEMA_FAILED" });

    const requeued = await store.requeue("job-1", { key: "retry-own-key", requestHash: "b".repeat(64) });
    expect(requeued.status).toBe("queued");
    expect(requeued.attempts).toHaveLength(2);
    expect(lastAttempt(requeued)).toMatchObject({ attemptNo: 2, key: "retry-own-key", eventId: null, startedAt: null });

    // attempt 1 的历史保留（不覆盖，spec §9.1）
    expect(requeued.attempts[0]).toMatchObject({ attemptNo: 1, eventId: "evt-1", errorCode: "SCHEMA_FAILED" });

    // SYLLABUS_CHANGED（不可重试）→ requeue 拒绝
    await store.create(createInput("job-2"));
    await store.markRunning("job-2", { attemptNo: 1, eventId: "evt-2" });
    await store.markFailed("job-2", { attemptNo: 1, errorCode: "SYLLABUS_CHANGED" });
    await expect(store.requeue("job-2", { key: "k", requestHash: "c".repeat(64) })).rejects.toThrow(/not retryable/);

    // queued 状态直接 requeue → 非法迁移
    await store.create(createInput("job-3"));
    await expect(store.requeue("job-3", { key: "k", requestHash: "c".repeat(64) })).rejects.toThrow(/invalid transition/);
  });

  it("markRecoveryRequired：running/failed 均可进入；终态（requeue/markRunning 均拒绝）", async () => {
    const { store } = await makeStore();
    await store.create(createInput());
    await store.markRunning("job-1", { attemptNo: 1, eventId: "evt-1" });
    const recovery = await store.markRecoveryRequired("job-1", { attemptNo: 1, errorCode: "ID_CONFLICT" });
    expect(recovery.status).toBe("recovery-required");
    expect(lastAttempt(recovery).errorCode).toBe("ID_CONFLICT");
    await expect(store.markRunning("job-1", { attemptNo: 1, eventId: "evt-x" })).rejects.toThrow(/invalid transition/);
    await expect(store.requeue("job-1", { key: "k", requestHash: "b".repeat(64) })).rejects.toThrow(/invalid transition/);
  });

  it("get / findByBusinessIdentity：同 jobId 最后一行生效；身份未命中 → null", async () => {
    const { store } = await makeStore();
    await store.create(createInput());
    await store.markRunning("job-1", { attemptNo: 1, eventId: "evt-1" });

    expect((await store.get("job-1"))?.status).toBe("running");
    expect(await store.get("nope")).toBeNull();

    const found = await store.findByBusinessIdentity("cabc", "syl-abc", "v1");
    expect(found?.jobId).toBe("job-1");
    expect(await store.findByBusinessIdentity("cabc", "syl-abc", "v2")).toBeNull();
  });

  it("listAll 返回全部 Job；同 jobId 以最新记录为准", async () => {
    const { store } = await makeStore();
    await store.create(createInput("job-1"));
    await store.create(createInput("job-2"));
    await store.markRunning("job-1", { attemptNo: 1, eventId: "evt-1" });

    const all = await store.listAll();
    expect(all).toHaveLength(2);
    const byId = new Map(all.map((job) => [job.jobId, job]));
    expect(byId.get("job-1")?.status).toBe("running");
    expect(byId.get("job-2")?.status).toBe("queued");
  });

  it("末行半写（append 崩溃截断）→ 读取跳过残行，完整记录可读", async () => {
    const { store, path } = await makeStore();
    await store.create(createInput());

    await appendFile(path, '{"jobId":"job-half","status":"queu', "utf8");
    expect(await store.get("job-half")).toBeNull(); // 残行跳过
    expect((await store.get("job-1"))?.status).toBe("queued"); // 完整记录可读
    expect(await store.listAll()).toHaveLength(1);
  });

  it("中部损坏 → 抛错（fail-closed；截断尾行若被后续 append 追平即属此类，交启动修复/运维）", async () => {
    const root = await mkdtemp(join(tmpdir(), "job-store-mid-"));
    tempRoots.push(root);
    const path = join(root, "authoring", "jobs.jsonl");
    await mkdir(dirname(path), { recursive: true });
    const valid = JSON.stringify({
      jobId: "job-1", courseId: "c", syllabusRevisionId: "syl-a", blueprintId: "v1",
      status: "queued", attempts: [], snapshotId: null, createdAt: "t", updatedAt: "t"
    });
    await writeFile(path, `${valid}\n{ broken middle\n${valid}\n`, "utf8");
    await expect(new GenerationJobStore(path).listAll()).rejects.toThrow(/损坏/);
  });

  it("create 时文件与父目录都不存在也可用（首写建目录）", async () => {
    const root = await mkdtemp(join(tmpdir(), "job-store-fresh-"));
    tempRoots.push(root);
    const store = new GenerationJobStore(join(root, "authoring", "nested", "jobs.jsonl"));
    const job = await store.create(createInput("fresh-1"));
    expect(job.status).toBe("queued");
  });
});
