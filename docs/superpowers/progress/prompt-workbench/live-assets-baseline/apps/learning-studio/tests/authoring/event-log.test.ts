import { appendFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EventLog } from "../../src/modules/authoring/event-log.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeLog(): Promise<EventLog> {
  const root = await mkdtemp(join(tmpdir(), "authoring-events-"));
  tempRoots.push(root);
  // Parent "authoring/" does NOT exist yet — the EventLog must create it.
  return new EventLog(join(root, "authoring", "events.jsonl"));
}

describe("EventLog", () => {
  it("started and terminal events share one id, and the authoring/ dir is auto-created", async () => {
    const log = await makeLog();
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "publish", requestHash: "h1" });
    await log.appendTerminal(started, "completed", { revisionId: "rev-1" });

    const all = await log.readAll();
    expect(all).toHaveLength(2);
    expect(all[0].phase).toBe("started");
    expect(all[0].id).toBe(started.id);
    expect(all[1].phase).toBe("completed");
    expect(all[1].id).toBe(started.id); // SAME id (spec §6.2)
    expect(all[1].result).toEqual({ revisionId: "rev-1" });
  });

  it("returns the latest completed event for a key", async () => {
    const log = await makeLog();
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    await log.appendTerminal(started, "completed", { draftRevision: 1 });
    expect((await log.completedEvent("k1"))?.result).toEqual({ draftRevision: 1 });
    expect(await log.completedEvent("missing")).toBeNull();
  });

  it("latestTerminal exposes aborted events while completedEvent does not", async () => {
    const log = await makeLog();
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    await log.appendTerminal(started, "aborted");
    expect((await log.latestTerminal("k1"))?.phase).toBe("aborted");
    expect(await log.completedEvent("k1")).toBeNull();
  });

  it("reconstructs the same events after reopening the file (persistence)", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-events-"));
    tempRoots.push(root);
    const file = join(root, "authoring", "events.jsonl");
    const log = new EventLog(file);
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    await log.appendTerminal(started, "completed", { draftRevision: 1 });
    const reopened = new EventLog(file);
    const all = await reopened.readAll();
    expect(all.map((event) => event.phase)).toEqual(["started", "completed"]);
    expect(all[0].id).toBe(all[1].id);
  });

  it("lists started events that never reached a terminal phase", async () => {
    const log = await makeLog();
    await log.appendStarted({ key: "k1", courseId: "c1", action: "publish", requestHash: "h1" });
    const done = await log.appendStarted({ key: "k2", courseId: "c2", action: "publish", requestHash: "h2" });
    await log.appendTerminal(done, "completed");
    const started = await log.startedEvents();
    expect(started).toHaveLength(1);
    expect(started[0].key).toBe("k1");
  });
});

describe("EventLog 半写尾行（v2 复审收口）", () => {
  it("末行被截断（append 中途崩溃）→ readAll 跳过残行返回之前的完整事件；repairTruncatedTail 隔离残行到 sidecar 并清洁重写主文件", async () => {
    const root = await mkdtemp(join(tmpdir(), "eventlog-tail-"));
    const file = join(root, "authoring", "events.jsonl");
    const log = new EventLog(file);
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    // 模拟 appendFile 中途崩溃：写入一个无换行的半行 JSON
    await appendFile(file, '{"id":"evt-half","ts":"2026-09-04T00:00:00.000Z","key":"k2","course', "utf8");

    const tolerant = new EventLog(file);
    const all = await tolerant.readAll(); // 不抛
    expect(all).toHaveLength(1);
    expect(all[0].key).toBe("k1");

    expect(await tolerant.repairTruncatedTail()).toBe(true);
    const sidecar = await readFile(`${file}.corrupt`, "utf8");
    expect(sidecar).toContain("# quarantined");
    expect(sidecar).toContain('"id":"evt-half"'); // 证据保留
    const main = await readFile(file, "utf8");
    expect(main).not.toContain("evt-half"); // 主文件已清洁
    expect((await tolerant.readAll()).map((e) => e.key)).toEqual(["k1"]); // 重开后仍完整可读

    // 修复后 append 不再产生“中部损坏”
    await tolerant.appendTerminal(started, "completed", {});
    expect((await new EventLog(file).readAll()).map((e) => e.phase)).toEqual(["started", "completed"]);
    await rm(root, { recursive: true, force: true });
  });

  it("中部损坏不属于截断 → readAll 抛错（fail-closed，交运维）；repairTruncatedTail 不动它", async () => {
    const root = await mkdtemp(join(tmpdir(), "eventlog-mid-"));
    const file = join(root, "authoring", "events.jsonl");
    const log = new EventLog(file);
    await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    await appendFile(file, "{ broken middle line\n", "utf8");
    await log.appendStarted({ key: "k3", courseId: "c3", action: "create", requestHash: "h3" });

    const reopened = new EventLog(file);
    await expect(reopened.readAll()).rejects.toThrow(/中部损坏/);
    expect(await reopened.repairTruncatedTail()).toBe(false); // 末行完好 → 不修
    await rm(root, { recursive: true, force: true });
  });
});
