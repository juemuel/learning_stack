import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  newReviewItemId,
  newReviewSessionId,
  reviewItemSchema,
  reviewSessionSchema,
  rebuildMarkerSchema,
  type RebuildMarker,
  type ReviewItem,
  type ReviewSessionRecord
} from "../../src/modules/review/review-schema.js";
import { ReviewStore } from "../../src/modules/review/review-store.js";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }))
  );
});

async function makeStore(prefix = "review-store-"): Promise<{ store: ReviewStore; root: string }> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return { store: new ReviewStore(root), root };
}

const SNAP = "snap-0123456789abcdef";

function makeItem(overrides: Partial<ReviewItem> = {}): ReviewItem {
  const now = new Date("2026-09-21T08:00:00Z").toISOString();
  return reviewItemSchema.parse({
    itemId: newReviewItemId(),
    courseId: "c-demo",
    questionId: "v1-q-1",
    sourceSnapshotId: SNAP,
    sourceBlueprintId: "v1",
    sourceActivityId: "v1-act-2",
    originBindingId: "v1-act-2-bind-req",
    knowledgePointIds: ["v1-core"],
    origin: "wrong-answer",
    status: "pending",
    passStreak: 0,
    lastResult: "gap-found",
    nextReviewAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides
  });
}

function makeSession(overrides: Partial<ReviewSessionRecord> = {}): ReviewSessionRecord {
  return reviewSessionSchema.parse({
    reviewSessionId: newReviewSessionId(),
    courseId: "c-demo",
    items: [
      { itemId: "review-itm-0000000000000001", questionId: "v1-q-1", sourceSnapshotId: SNAP, answered: false, result: null }
    ],
    mode: "review",
    key: "rk-1",
    requestHash: "abc",
    startedAt: new Date("2026-09-21T08:00:00Z").toISOString(),
    endedAt: null,
    ...overrides
  });
}

function makeMarker(overrides: Partial<RebuildMarker> = {}): RebuildMarker {
  return rebuildMarkerSchema.parse({
    courseId: "c-demo",
    snapshotId: SNAP,
    syllabusRevisionId: "syl-0000000000000001",
    blueprintId: "v1",
    requestedAt: new Date("2026-09-21T08:00:00Z").toISOString(),
    ...overrides
  });
}

describe("ReviewStore items（原子写/读/更新 + 自然键查重，spec §3.1/§3.3）", () => {
  it("写后可读回；目录布局为 <root>/<courseId>/items/<itemId>.json", async () => {
    const { store, root } = await makeStore();
    const item = makeItem();
    await store.saveItem(item);

    expect(existsSync(join(root, "c-demo", "items", `${item.itemId}.json`))).toBe(true);
    const read = await store.readItem("c-demo", item.itemId);
    expect(read).toEqual({ ...item, source: { kind: "version-snapshot", snapshotId: SNAP } });
  });

  it("整体覆盖写 = 更新路径（passStreak/status 推进后重写）", async () => {
    const { store } = await makeStore();
    const item = makeItem();
    await store.saveItem(item);
    const advanced = { ...item, passStreak: 3, status: "mastered" as const, updatedAt: new Date().toISOString() };
    await store.saveItem(advanced);
    expect(await store.readItem("c-demo", item.itemId)).toMatchObject({ passStreak: 3, status: "mastered" });
  });

  it("listItems 返回课程全部项；缺失目录 → 空数组", async () => {
    const { store } = await makeStore();
    await store.saveItem(makeItem({ questionId: "v1-q-1" }));
    await store.saveItem(makeItem({ questionId: "v1-q-2", origin: "reviewable", lastResult: null }));
    const listed = await store.listItems("c-demo");
    expect(listed.map((item) => item.questionId).sort()).toEqual(["v1-q-1", "v1-q-2"]);
    expect(await store.listItems("c-none")).toEqual([]);
  });

  it("自然键 (courseId, sourceSnapshotId, questionId) 查重；跨快照同题不算重复", async () => {
    const { store } = await makeStore();
    await store.saveItem(makeItem({ questionId: "v1-q-1" }));
    expect(await store.findItemByNaturalKey("c-demo", SNAP, "v1-q-1")).toMatchObject({ questionId: "v1-q-1" });
    expect(await store.findItemByNaturalKey("c-demo", SNAP, "v1-q-9")).toBeNull();
    // 同题不同快照 → 不同复习对象
    expect(await store.findItemByNaturalKey("c-demo", "snap-fedcba9876543210", "v1-q-1")).toBeNull();
    expect(await store.findItemByNaturalKey("c-other", SNAP, "v1-q-1")).toBeNull();
  });

  it("非法 id/课程名 → 读路径返回 null（路径穿越防护同 LearningStore）", async () => {
    const { store } = await makeStore();
    expect(await store.readItem("c-demo", "../../etc/passwd")).toBeNull();
    expect(await store.readItem("..%2F..", "review-itm-0000000000000001")).toBeNull();
  });
});

describe("ReviewStore sessions（写读 + 幂等键定位，spec §3.2）", () => {
  it("写后可读回；目录布局为 <root>/<courseId>/sessions/<id>.json", async () => {
    const { store, root } = await makeStore();
    const session = makeSession();
    await store.saveSession(session);
    expect(existsSync(join(root, "c-demo", "sessions", `${session.reviewSessionId}.json`))).toBe(true);
    expect(await store.readSession("c-demo", session.reviewSessionId)).toEqual({ ...session, items: session.items.map(item => ({ ...item, source: { kind: "version-snapshot", snapshotId: SNAP } })) });
  });

  it("findSessionByKey：同 courseId+key 返回原会话；不同 key/课程 → null", async () => {
    const { store } = await makeStore();
    const session = makeSession();
    await store.saveSession(session);
    expect((await store.findSessionByKey("c-demo", "rk-1"))?.reviewSessionId).toBe(session.reviewSessionId);
    expect(await store.findSessionByKey("c-demo", "rk-2")).toBeNull();
    expect(await store.findSessionByKey("c-other", "rk-1")).toBeNull();
  });
});

describe("ReviewStore rebuild 标记（写/读/删 + 列举，spec §3.3/§4.1）", () => {
  it("标记写读删；布局为 <root>/rebuild/<courseId>/<snapshotId>.json", async () => {
    const { store, root } = await makeStore();
    const marker = makeMarker();
    await store.writeMarker(marker);
    const file = join(root, "rebuild", "c-demo", `${SNAP}.json`);
    expect(existsSync(file)).toBe(true);
    expect(await store.readMarker("c-demo", SNAP)).toEqual(marker);

    await store.deleteMarker("c-demo", SNAP);
    expect(existsSync(file)).toBe(false);
    expect(await store.readMarker("c-demo", SNAP)).toBeNull();
    // 删除不存在的标记是幂等 no-op
    await expect(store.deleteMarker("c-demo", SNAP)).resolves.toBeUndefined();
  });

  it("listMarkers 返回全部待补齐标记（跨课程）；无标记 → 空数组", async () => {
    const { store } = await makeStore();
    expect(await store.listMarkers()).toEqual([]);
    await store.writeMarker(makeMarker());
    await store.writeMarker(makeMarker({ courseId: "c-two", snapshotId: "snap-fedcba9876543210" }));
    const markers = await store.listMarkers();
    expect(markers.map((m) => [m.courseId, m.snapshotId]).sort()).toEqual([
      ["c-demo", SNAP],
      ["c-two", "snap-fedcba9876543210"]
    ]);
  });

  it("损坏的标记文件被 fail-closed 跳过（不炸恢复器）", async () => {
    const { store, root } = await makeStore();
    await store.writeMarker(makeMarker());
    await writeFile(join(root, "rebuild", "c-demo", "snap-fedcba9876543210.json"), "{ not json", "utf8");
    const markers = await store.listMarkers();
    expect(markers).toHaveLength(1);
    expect(markers[0]?.snapshotId).toBe(SNAP);
  });
});

describe("review-schema（id 工厂与枚举边界，spec §3.1/§3.2）", () => {
  it("id 工厂产出约定前缀 + 16 hex；schema 拒绝非法形态", async () => {
    expect(newReviewItemId()).toMatch(/^review-itm-[0-9a-f]{16}$/);
    expect(newReviewSessionId()).toMatch(/^review-ses-[0-9a-f]{16}$/);
    expect(() => reviewItemSchema.parse({ ...makeItem(), itemId: "review-itm-short" })).toThrow();
    expect(() => reviewItemSchema.parse({ ...makeItem(), status: "reviewing" })).toThrow();
    expect(() => reviewItemSchema.parse({ ...makeItem(), origin: "ai-generated" })).toThrow();
    expect(() => reviewSessionSchema.parse({ ...makeSession(), mode: "mock" })).toThrow();
  });

  it("schema 不感知快照契约字段（计划校对 2026-09-21 #2：contractRevisionId 明确排除）", async () => {
    const item = makeItem();
    expect(Object.keys(item)).not.toContain("contractRevisionId");
    const marker = makeMarker();
    expect(Object.keys(marker)).not.toContain("contractRevisionId");
    // 多余字段传入会被 strip（zod 默认），不进入存储记录
    const parsed = reviewItemSchema.parse({ ...item, contractRevisionId: "ctr-shouldbestripped01" });
    expect(parsed).toEqual(item);
  });
});
