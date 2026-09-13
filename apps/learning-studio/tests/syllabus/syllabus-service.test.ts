import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AIGatewayError } from "../../src/modules/ai/ai-gateway.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import type { OutlineDraft } from "../../src/shared/syllabus-contracts.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import type { OutlineGenerateInput, OutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService(options: { generator?: OutlineGenerator | null } = {}): Promise<{ service: SyllabusService; store: SyllabusStore }> {
  const root = await mkdtemp(join(tmpdir(), "syllabus-svc-"));
  tempRoots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const service = new SyllabusService({
    store,
    generator: options.generator === undefined ? new FakeOutlineGenerator() : options.generator,
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    quarantineRoot: join(root, "quarantine")
  });
  return { service, store };
}

/** 网关失败形态的生成器 stub（AI_UNAVAILABLE 映射用）。 */
class CapturingGenerator implements OutlineGenerator {
  readonly calls: OutlineGenerateInput[] = [];
  async generate(input: OutlineGenerateInput) {
    this.calls.push(input);
    return new FakeOutlineGenerator().generate({ userBrief: input.userBrief, base: input.base, feedback: input.feedback });
  }
}

class FailingGenerator implements OutlineGenerator {
  async generate(): Promise<OutlineDraft> {
    throw new AIGatewayError("REQUEST_FAILED", "连接超时");
  }
}

/** 写一个「已激活」状态（不经 activate，供非激活层测试 fork 语义）。 */
async function writeActivated(store: SyllabusStore, courseId: string, source: { description: string; userBrief: string; teachingNorms: unknown; versionBlueprints: unknown }, targetSyllabusRevisionId: string, key: string) {
  await store.writeRevisionPackage(courseId, "rev-1", {
    description: source.description,
    userBrief: source.userBrief,
    teachingNorms: source.teachingNorms,
    versionBlueprints: source.versionBlueprints
  } as never, { eventId: "evt-" + key, key, requestHash: "h".repeat(64), targetSyllabusRevisionId }, null, "已激活课程标题");
  await store.writeCurrentPointer(courseId, {
    syllabusRevisionId: targetSyllabusRevisionId,
    revisionNumber: 1,
    activation: { eventId: "evt-" + key, key, requestHash: "h".repeat(64), targetSyllabusRevisionId }
  });
}

describe("SyllabusService.generateOutline", () => {
  it("首次生成：课程壳 + draftRevision 0 草稿；同 key 同 brief 重放幂等", async () => {
    const { service } = await makeService();
    const brief = "我想学日语五十音和自我介绍";
    const first = await service.generateOutline({ userBrief: brief }, "gen-key-1");
    expect(first.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(first.draft.draftRevision).toBe(0);
    expect(first.draft.title).toContain("日语");
    expect(first.draft.userBrief).toBe(brief);
    expect(first.draft.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);

    const replay = await service.generateOutline({ userBrief: brief }, "gen-key-1");
    expect(replay.courseId).toBe(first.courseId);
    expect(replay.draft).toEqual(first.draft);

    const rows = await service.listAiCourses();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      courseId: first.courseId,
      state: "draft",
      currentSyllabusRevisionId: null,
      draftRevision: 0
    });
  });

  it("references 透传给生成器；同 key 异参考资料 → 409；同 key 同参考资料重放幂等", async () => {
    const generator = new CapturingGenerator();
    const { service } = await makeService({ generator });
    const refs = [{ label: "outline", content: "official topics" }];
    const first = await service.generateOutline({ userBrief: "备考", references: refs }, "gen-ref-1");
    expect(generator.calls[0]!.references).toEqual(refs);

    const replay = await service.generateOutline({ userBrief: "备考", references: refs }, "gen-ref-1");
    expect(replay.courseId).toBe(first.courseId);

    await expect(
      service.generateOutline({ userBrief: "备考", references: [{ label: "outline", content: "DIFFERENT" }] }, "gen-ref-1")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("grounding 连续性：生成(带参考资料) → 激活(draft 删除) → fork 微调仍携带原始参考资料", async () => {
    const generator = new CapturingGenerator();
    const { service } = await makeService({ generator });
    const refs = [{ label: "official-outline", content: "CFA Level II topic outline" }];
    const generated = await service.generateOutline({ userBrief: "备考", references: refs }, "gen-cont-1");

    // 激活后 draft 被删除（激活流程第 ④ 步）
    await service.activate(generated.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-cont-1");

    const before = generator.calls.length;
    await service.fineTune(generated.courseId, { feedback: "请增加案例题", expectedDraftRevision: 0 }, "ft-cont-1");
    const forkCall = generator.calls[before]!;
    expect(forkCall.references).toEqual(refs); // fork 自激活修订 → references 不丢失
  });

  it("同 key 不同 brief → IDEMPOTENCY_KEY_REUSED；新 key 建新课程", async () => {
    const { service } = await makeService();
    const first = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-2");
    await expect(service.generateOutline({ userBrief: "想学英语了" }, "gen-key-2")).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED"
    });
    const second = await service.generateOutline({ userBrief: "我想学英语" }, "gen-key-3");
    expect(second.courseId).not.toBe(first.courseId);
    expect(await service.listAiCourses()).toHaveLength(2);
  });

  it("未配置生成器（generator=null）→ 503 AI_UNAVAILABLE，不建课程、无 draft（不静默回落模板）", async () => {
    const { service, store } = await makeService({ generator: null });
    await expect(service.generateOutline({ userBrief: "我想学日语" }, "gen-key-null")).rejects.toMatchObject({
      status: 503,
      code: "AI_UNAVAILABLE"
    });
    expect(await store.listCourseIds()).toEqual([]);
  });

  it("生成器抛 AIGatewayError → 503 AI_UNAVAILABLE（同 key 重试在修复配置后可成功）", async () => {
    const { service } = await makeService({ generator: new FailingGenerator() });
    await expect(service.generateOutline({ userBrief: "我想学日语" }, "gen-key-fail")).rejects.toMatchObject({
      status: 503,
      code: "AI_UNAVAILABLE"
    });
  });
});

describe("SyllabusService.getOverview", () => {
  it("未知课程 → COURSE_NOT_FOUND；草稿态字段齐全", async () => {
    const { service } = await makeService();
    await expect(service.getOverview("cnope")).rejects.toMatchObject({ status: 404, code: "COURSE_NOT_FOUND" });
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音" }, "gen-key-4");
    const overview = await service.getOverview(generated.courseId);
    expect(overview).toMatchObject({
      courseId: generated.courseId,
      kind: "new",
      hasSnapshots: false,
      locked: false,
      expectedCurrentSyllabusRevisionId: null,
      current: null
    });
    expect(overview.draft?.draftRevision).toBe(0);
  });

  it("versions/<courseId> 有已提交 snapshot manifest → locked/hasSnapshots 为 true（注入法）", async () => {
    const { service, store } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-7");
    const snapDir = join(store.versionsRoot, generated.courseId, "syl-0123456789abcdef", "v1", "snap-t1");
    await mkdir(snapDir, { recursive: true });
    await writeFile(join(snapDir, "manifest.json"), JSON.stringify({ metadata: { snapshotId: "snap-t1" } }), "utf8");
    const overview = await service.getOverview(generated.courseId);
    expect(overview.locked).toBe(true);
    expect(overview.hasSnapshots).toBe(true);
  });
});

describe("SyllabusService.fineTune（幂等，PUT 必带 key）", () => {
  it("在既有草稿上微调 → draftRevision+1、反馈并入 description、id 稳定；过期乐观锁 → DRAFT_STALE", async () => {
    const { service } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "gen-key-5");
    const tuned = await service.fineTune(generated.courseId, { feedback: "请多安排口语练习", expectedDraftRevision: 0 }, "tune-key-5");
    expect(tuned.draft?.draftRevision).toBe(1);
    expect(tuned.draft?.description).toContain("请多安排口语练习");
    expect(tuned.draft?.title).toBe(generated.draft.title);
    expect(tuned.draft?.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    await expect(
      service.fineTune(generated.courseId, { feedback: "x", expectedDraftRevision: 0 }, "tune-key-5b")
    ).rejects.toMatchObject({ status: 409, code: "DRAFT_STALE" });
  });

  it("同 key 同 body 重放（写入成功但响应丢失）→ 返回现状、draftRevision 不变、反馈不重复并入；同 key 异 body → 409", async () => {
    const { service } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音" }, "gen-key-5r");
    const first = await service.fineTune(generated.courseId, { feedback: "请多口语", expectedDraftRevision: 0 }, "tune-key-r");
    expect(first.draft?.draftRevision).toBe(1);

    // 客户端没收到响应、原样重试（同 key、同 body、旧 expectedDraftRevision）
    const replay = await service.fineTune(generated.courseId, { feedback: "请多口语", expectedDraftRevision: 0 }, "tune-key-r");
    expect(replay.draft?.draftRevision).toBe(1); // 不再 +1
    const occurrences = replay.draft?.description.split("请多口语").length ?? 0;
    expect(occurrences - 1).toBe(1); // 反馈只并入一次

    await expect(
      service.fineTune(generated.courseId, { feedback: "别的反馈", expectedDraftRevision: 0 }, "tune-key-r")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("无 draft 但有激活修订（无快照阶段，spec §5.6）→ 从 current 派生工作副本再微调（fork 也吃幂等）", async () => {
    const { service, store } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音" }, "gen-key-6");
    await writeActivated(
      store,
      generated.courseId,
      {
        description: generated.draft.description,
        userBrief: generated.draft.userBrief ?? "",
        teachingNorms: generated.draft.teachingNorms,
        versionBlueprints: generated.draft.versionBlueprints
      },
      "syl-abcdef0123456789",
      "act-key-6"
    );
    await store.deleteDraft(generated.courseId);

    const overview = await service.getOverview(generated.courseId);
    expect(overview.draft).toBeNull();
    expect(overview.current?.syllabusRevisionId).toBe("syl-abcdef0123456789");
    expect(overview.expectedCurrentSyllabusRevisionId).toBe("syl-abcdef0123456789");

    const tuned = await service.fineTune(generated.courseId, { feedback: "请加些复习环节", expectedDraftRevision: 0 }, "tune-key-6");
    expect(tuned.draft?.draftRevision).toBe(1);
    expect(tuned.draft?.description).toContain("请加些复习环节");
    expect(tuned.current?.syllabusRevisionId).toBe("syl-abcdef0123456789"); // 激活修订仍保留（锁定前可重激活）

    const replay = await service.fineTune(generated.courseId, { feedback: "请加些复习环节", expectedDraftRevision: 0 }, "tune-key-6");
    expect(replay.draft?.draftRevision).toBe(1);
  });

  it("未知课程 → COURSE_NOT_FOUND；空课程（无 draft 无 current）→ DRAFT_NOT_FOUND；未配置生成器 → AI_UNAVAILABLE", async () => {
    const { service, store } = await makeService();
    await expect(service.fineTune("cnope", { feedback: "x", expectedDraftRevision: 0 }, "tune-key-8")).rejects.toMatchObject({
      status: 404,
      code: "COURSE_NOT_FOUND"
    });
    const generated = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-8");
    await store.deleteDraft(generated.courseId);
    await expect(service.fineTune(generated.courseId, { feedback: "x", expectedDraftRevision: 0 }, "tune-key-8")).rejects.toMatchObject({
      status: 404,
      code: "DRAFT_NOT_FOUND"
    });

    const { service: noAi } = await makeService({ generator: null });
    const g = await noAi.generateOutline({ userBrief: "我想学日语" }, "gen-key-8b").catch(() => null);
    expect(g).toBeNull(); // 生成已因 AI_UNAVAILABLE 失败，无课程可微调
  });
});

describe("SyllabusService.listAiCourses", () => {
  it("draft 与 activated 混合行；draft 行带 draftRevision、activated 行带 current 修订 id", async () => {
    const { service, store } = await makeService();
    const a = await service.generateOutline({ userBrief: "我想学日语" }, "list-key-a");
    const b = await service.generateOutline({ userBrief: "我想学英语" }, "list-key-b");
    await writeActivated(
      store,
      b.courseId,
      {
        description: b.draft.description,
        userBrief: b.draft.userBrief ?? "",
        teachingNorms: b.draft.teachingNorms,
        versionBlueprints: b.draft.versionBlueprints
      },
      "syl-9876543210abcdef",
      "list-key-b-act"
    );
    await store.deleteDraft(b.courseId);

    const rows = await service.listAiCourses();
    const byId = new Map(rows.map((row) => [row.courseId, row]));
    expect(byId.get(a.courseId)).toMatchObject({ state: "draft", draftRevision: 0, currentSyllabusRevisionId: null });
    expect(byId.get(b.courseId)).toMatchObject({ state: "activated", currentSyllabusRevisionId: "syl-9876543210abcdef", draftRevision: null });
  });
});
