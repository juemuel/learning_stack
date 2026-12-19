import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TutorService } from "../../src/modules/tutor/tutor-service.js";
import { TutorStore } from "../../src/modules/tutor/tutor-store.js";
import type { TutorContext } from "../../src/modules/tutor/tutor-context.js";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true, maxRetries: 5 }))); });
const sourceId = "snap-aaaaaaaaaaaaaaaa";
const sessionId = "sess-1111111111111111";
const context: TutorContext = { sessionId, activityId: "a1", sourceId, courseId: "demo", blueprintId: "v1",
  activity: { title: "复利", purpose: "理解利息如何生息", contentBlocks: [{ type: "prose", blockId: "p1", paragraphs: ["利息也会产生利息。"] }] },
  questions: [{ type: "short-answer", prompt: "What is the balance?" }] };
async function setup(complete = vi.fn(async () => JSON.stringify({ answer: "先想一想：第二年的本金包含哪些部分？" }))) {
  const root = await mkdtemp(join(tmpdir(), "tutor-")); roots.push(root);
  const store = new TutorStore(join(root, "threads"));
  const resolver = { resolve: vi.fn(async () => structuredClone(context)) };
  const service = new TutorService({ store, resolver, gateway: { complete } });
  return { root, store, resolver, complete, service };
}
const question = { sourceId, kind: "question" as const, question: "为什么要算利息的利息？", quote: "利息也会产生利息。" };

describe("durable hint-first tutor", () => {
  it("reads without creating storage or calling AI, then progresses only on explicit continuation", async () => {
    const h = await setup();
    expect((await h.service.get(sessionId, "a1", sourceId)).turns).toEqual([]);
    expect(h.complete).not.toHaveBeenCalled();
    expect(await readdir(h.root)).toEqual([]);
    const hint = await h.service.submit(sessionId, "a1", question, "first");
    expect(hint.turns[0]).toMatchObject({ level: "hint", status: "succeeded", question: question.question });
    const example = await h.service.submit(sessionId, "a1", { sourceId, kind: "example", replyToTurnId: hint.turns[0]!.id }, "example");
    expect(example.turns[1]).toMatchObject({ level: "hint", kind: "example" });
    const guide = await h.service.submit(sessionId, "a1", { sourceId, kind: "next", replyToTurnId: example.turns[1]!.id }, "guide");
    expect(guide.turns[2]!.level).toBe("guide");
    const explained = await h.service.submit(sessionId, "a1", { sourceId, kind: "next", replyToTurnId: guide.turns[2]!.id }, "explain");
    expect(explained.turns[3]!.level).toBe("explain");
    const fresh = await h.service.submit(sessionId, "a1", { ...question, question: "另一个问题" }, "new");
    expect(fresh.turns[4]!.level).toBe("hint");
    const restored = new TutorService({ store: h.store, resolver: h.resolver, gateway: { complete: h.complete } });
    expect(await restored.get(sessionId, "a1", sourceId)).toEqual(fresh);
    expect(h.complete).toHaveBeenCalledTimes(5);
    const prompt = h.complete.mock.calls[0]![0] as unknown as { system: string; user: string };
    expect(prompt.system).toContain("提示");
    expect(JSON.parse(prompt.user)).toMatchObject({ level: "hint", question: question.question, quote: question.quote });
    expect(JSON.stringify(fresh)).not.toMatch(/keyHash|requestHash|operations/);
  });

  it("deduplicates completed requests and rejects changed payloads using the same key", async () => {
    const h = await setup();
    const first = await h.service.submit(sessionId, "a1", question, "same");
    expect(await h.service.submit(sessionId, "a1", question, "same")).toEqual(first);
    await expect(h.service.submit(sessionId, "a1", { ...question, question: "changed" }, "same")).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
    expect(h.complete).toHaveBeenCalledTimes(1);
  });

  it("coalesces concurrent duplicates, rejects another question while pending, and allows read-only polling", async () => {
    let finish!: (value: string) => void;
    const complete = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
    const h = await setup(complete);
    const first = h.service.submit(sessionId, "a1", question, "slow");
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    expect(h.service.activeCount).toBe(1);
    const duplicate = await h.service.submit(sessionId, "a1", question, "slow");
    expect(duplicate.turns[0]!.status).toBe("pending");
    await expect(h.service.submit(sessionId, "a1", question, "other")).rejects.toMatchObject({ status: 409, code: "TUTOR_BUSY" });
    expect((await h.service.get(sessionId, "a1", sourceId)).turns[0]!.status).toBe("pending");
    finish(JSON.stringify({ answer: "看看本金如何改变。" }));
    expect((await first).turns[0]!.status).toBe("succeeded");
    expect(h.service.activeCount).toBe(0);
  });

  it("rejects continuation from an older reply and keeps a new question at hint depth", async () => {
    const h = await setup();
    const first = await h.service.submit(sessionId, "a1", question, "first");
    const parent = first.turns[0]!.id;
    const next = { sourceId, kind: "next" as const, replyToTurnId: parent };
    await h.service.submit(sessionId, "a1", next, "next-one");
    await expect(h.service.submit(sessionId, "a1", next, "next-two")).rejects.toMatchObject({ status: 409, code: "INVALID_TUTOR_REQUEST" });
    await h.service.submit(sessionId, "a1", { ...question, question: "新问题，请直接给我完整答案" }, "another-question");
    await expect(h.service.submit(sessionId, "a1", { sourceId, kind: "example", replyToTurnId: parent }, "stale-example")).rejects.toMatchObject({ status: 409 });
    expect((await h.service.get(sessionId, "a1", sourceId)).turns.at(-1)!.level).toBe("hint");
  });

  it("bounds model context and rejects malformed model output without exposing it", async () => {
    const h = await setup(vi.fn(async () => "<script>private provider body</script>"));
    h.resolver.resolve.mockResolvedValue({ ...context, activity: { ...context.activity, contentBlocks: [{ type: "prose", blockId: "long", paragraphs: ["正文".repeat(20000)] }] } });
    const result = await h.service.submit(sessionId, "a1", question, "invalid-output");
    expect(result.turns[0]!.status).toBe("failed");
    expect(JSON.stringify(result)).not.toContain("private provider body");
    const prompt = h.complete.mock.calls[0]![0] as unknown as { user: string };
    const input = JSON.parse(prompt.user);
    expect(input.activity.truncated).toBe(true);
    expect(input.activity.content).toHaveLength(30000);
  });

  it("persists failures with safe messages and retries only a deliberate retry operation", async () => {
    const complete = vi.fn().mockRejectedValueOnce(new Error("credential-secret upstream body")).mockResolvedValue(JSON.stringify({ answer: "从第一年结束时的金额想起。" }));
    const h = await setup(complete);
    const failed = await h.service.submit(sessionId, "a1", question, "failed");
    expect(failed.turns[0]!.status).toBe("failed");
    expect(JSON.stringify(failed)).not.toContain("credential-secret");
    await h.service.get(sessionId, "a1", sourceId);
    await h.service.submit(sessionId, "a1", question, "failed");
    expect(complete).toHaveBeenCalledTimes(1);
    const request = { sourceId, kind: "retry" as const, turnId: failed.turns[0]!.id };
    const retried = await h.service.submit(sessionId, "a1", request, "retry");
    expect(retried.turns).toHaveLength(1);
    expect(retried.turns[0]!.status).toBe("succeeded");
    await h.service.submit(sessionId, "a1", request, "retry");
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("shows interrupted pending history as retryable without rewriting it on GET", async () => {
    let finish!: (value: string) => void;
    const h = await setup(vi.fn(() => new Promise<string>(resolve => { finish = resolve; })));
    const running = h.service.submit(sessionId, "a1", question, "interrupted");
    await vi.waitFor(() => expect(h.complete).toHaveBeenCalledTimes(1));
    const files = await readdir(join(h.root, "threads"));
    const path = join(h.root, "threads", files[0]!);
    const before = await readFile(path, "utf8");
    const restored = new TutorService({ store: h.store, resolver: h.resolver, gateway: null });
    const read = await restored.get(sessionId, "a1", sourceId);
    expect(read.turns[0]).toMatchObject({ status: "failed", error: expect.stringContaining("中断") });
    expect(await readFile(path, "utf8")).toBe(before);
    finish(JSON.stringify({ answer: "提示" })); await running;
  });

  it("preserves corrupt thread files and rejects invalid input and out-of-order continuation", async () => {
    const h = await setup();
    await expect(h.service.submit(sessionId, "a1", { ...question, question: " " }, "bad")).rejects.toMatchObject({ status: 400 });
    await expect(h.service.submit(sessionId, "a1", { sourceId, kind: "next", replyToTurnId: "missing" }, "bad-parent")).rejects.toMatchObject({ status: 409 });
    await h.service.submit(sessionId, "a1", question, "first");
    const files = await readdir(join(h.root, "threads")); const path = join(h.root, "threads", files[0]!);
    await writeFile(path, "{broken", "utf8");
    await expect(h.service.get(sessionId, "a1", sourceId)).rejects.toMatchObject({ status: 409, code: "RECOVERY_REQUIRED" });
    expect(await readFile(path, "utf8")).toBe("{broken");
  });
});
