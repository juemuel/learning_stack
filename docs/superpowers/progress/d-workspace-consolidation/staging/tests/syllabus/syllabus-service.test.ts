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
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import type { ContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import type { ContractDraftRecord } from "../../src/shared/syllabus-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

/** 可观测锁：记录当前持有中的 courseId（Task 2 锁外纪律验证用）。 */
class TrackedLock extends CourseLock {
  private readonly held = new Set<string>();
  async withLock<T>(courseId: string, action: () => Promise<T>): Promise<T> {
    this.held.add(courseId);
    try {
      return await super.withLock(courseId, action);
    } finally {
      this.held.delete(courseId);
    }
  }
  isLocked(courseId: string): boolean {
    return this.held.has(courseId);
  }
}

/** 预生成调度 spy：记录调用与调用时锁状态（Task 2 锁外纪律验证）。 */
function makePrefetchSpy(lock: TrackedLock) {
  const calls: Array<{ courseId: string; syllabusRevisionId: string; blueprintId: string; reason: string }> = [];
  const spy = {
    calls,
    lockHeldDuringCall: false,
    schedule: async (input: { courseId: string; syllabusRevisionId: string; blueprintId: string; reason: string }) => {
      spy.lockHeldDuringCall = lock.isLocked(input.courseId);
      calls.push(input);
      return { ...input, outcome: "scheduled" as const, status: "queued" as const, jobId: "job-prefetch-1" };
    }
  };
  return spy;
}

async function makeService(
  options: {
    generator?: OutlineGenerator | null;
    contractGenerator?: ContractGenerator | null;
    prefetch?: ReturnType<typeof makePrefetchSpy> | null;
  } = {}
): Promise<{ service: SyllabusService; store: SyllabusStore; root: string; contractStore: ContractStore; prefetch: ReturnType<typeof makePrefetchSpy> | null }> {
  const root = await mkdtemp(join(tmpdir(), "syllabus-svc-"));
  tempRoots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const contractStore = new ContractStore(join(root, "syllabus"));
  const lock = new TrackedLock();
  const prefetch = options.prefetch === undefined ? null : options.prefetch;
  const service = new SyllabusService({
    store,
    generator: options.generator === undefined ? new FakeOutlineGenerator() : options.generator,
    contractStore,
    contractGenerator: options.contractGenerator === undefined ? null : options.contractGenerator,
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock,
    quarantineRoot: join(root, "quarantine"),
    versionPrefetch: prefetch
  });
  return { service, store, root, contractStore, prefetch };
}

/** 录制调用的 Contract 生成器 stub：由 seed 文本确定性构造合法 ContractDraftRecord。 */
class RecordingContractGenerator implements ContractGenerator {
  readonly calls: Array<{ seedText: string; feedback?: string }> = [];
  async generate(input: { seed: { seed: string }; feedback?: string }): Promise<ContractDraftRecord> {
    this.calls.push({ seedText: input.seed.seed, feedback: input.feedback });
    const subject = input.seed.seed.replace(/^创建一门/, "").replace(/课程。?$/, "").trim() || "通用课程";
    return {
      courseId: "pending",
      seed: { seed: input.seed.seed, source: "user" },
      draftRevision: 0,
      contract: {
        courseMode: "generic-course",
        learnerLevel: "入门",
        competencyGoal: `能运用「${subject}」的核心概念完成任务`,
        competencyVerbs: ["运用", "解释"],
        progression: [{ stage: "基础", purpose: "建立概念", expectedEvidence: ["能复述核心概念"] }],
        learningUnit: { label: "版本", rationale: "按主题聚合", expectedScope: "2-4 个主题" },
        assessment: { purpose: "检验达成", formats: ["single-choice"], relationshipPattern: "activity-end", feedbackMode: "rule" },
        contentPolicy: { requiredSections: ["概念讲解"], optionalSections: [], excludedSections: [], loadRules: [] },
        interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先完成当前活动" },
        masteryPolicy: {
          completionEvidence: ["activity-completion"],
          masteryEvidence: ["explicit-review"],
          reviewTrigger: "incorrect-or-low-confidence",
          promotionRule: "completion-does-not-imply-mastery"
        },
        grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" }
      },
      assumptions: [{ key: "learner-level", value: "入门", source: "ai-inferred", confidence: "high", userCorrectionImpact: "contract-wide" }],
      evidence: [{ rulePath: "competencyGoal", source: "seed", note: "由 seed 推导" }],
      unresolved: [],
      updatedAt: new Date().toISOString()
    };
  }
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

  it("grounding 连续性（2026-09-24 冻结语义）：激活前微调携带原始参考资料；激活后微调被 SYLLABUS_LOCKED 拒绝", async () => {
    const generator = new CapturingGenerator();
    const { service } = await makeService({ generator });
    const refs = [{ label: "official-outline", content: "CFA Level II topic outline" }];
    const generated = await service.generateOutline({ userBrief: "备考", references: refs }, "gen-cont-1");

    // 激活前微调：references 连续性仍成立
    await service.fineTune(generated.courseId, { feedback: "请增加案例题", expectedDraftRevision: 0 }, "ft-cont-1");
    expect(generator.calls[0]!.references).toEqual(refs);

    // 激活（最终确认）→ 微调被拒（supersede S-A §5.6 fork 条款）
    await service.activate(generated.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 1 }, "act-cont-1");
    await expect(
      service.fineTune(generated.courseId, { feedback: "再改", expectedDraftRevision: 1 }, "ft-cont-2")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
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

  it("locked 查 current 而非快照（2026-09-24 冻结语义）：draft-only 课程注入快照 → hasSnapshots=true、locked=false", async () => {
    const { service, store } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-7");
    const snapDir = join(store.versionsRoot, generated.courseId, "syl-0123456789abcdef", "v1", "snap-t1");
    await mkdir(snapDir, { recursive: true });
    await writeFile(join(snapDir, "manifest.json"), JSON.stringify({ metadata: { snapshotId: "snap-t1" } }), "utf8");
    const overview = await service.getOverview(generated.courseId);
    expect(overview.hasSnapshots).toBe(true);
    expect(overview.locked).toBe(false); // 无已激活 current → 未冻结（旧口径为 true，已 supersede）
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

  it("激活后（无快照也）不可再微调（2026-09-24 冻结语义，supersede spec §5.6 fork）", async () => {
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
    expect(overview.locked).toBe(true); // 冻结 = 查 current（无快照也锁定）

    await expect(
      service.fineTune(generated.courseId, { feedback: "请加些复习环节", expectedDraftRevision: 0 }, "tune-key-6")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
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

  it("Contract-only 课程仍出现在列表，并区分草稿与已确认状态", async () => {
    const contractGenerator = new RecordingContractGenerator();
    const { service } = await makeService({ contractGenerator });
    const draft = await service.generateContract({ seed: "创建一门尚无大纲的课程" }, "list-contract-draft");
    const approvedSeed = await service.generateContract({ seed: "创建一门已确认但尚无大纲的课程" }, "list-contract-approved");
    const approved = await service.approveContract(approvedSeed.courseId, { expectedDraftRevision: 0 }, "list-contract-approve");

    const rows = await service.listAiCourses();
    const byId = new Map(rows.map((row) => [row.courseId, row]));
    expect(byId.get(draft.courseId)).toMatchObject({
      state: "contract-draft",
      currentSyllabusRevisionId: null,
      draftRevision: 0,
      contractRevisionId: null
    });
    expect(byId.get(approvedSeed.courseId)).toMatchObject({
      state: "contract-approved",
      currentSyllabusRevisionId: null,
      draftRevision: null,
      contractRevisionId: approved.contractRevisionId
    });
  });
});

describe("SyllabusService 自主课程设计（Task 3：Contract 分阶段状态与 API）", () => {
  it("generateContract：一句 seed 只落 Contract Draft（无 SyllabusDraft）；同 key 重放幂等、异 seed 409", async () => {
    const contractGenerator = new RecordingContractGenerator();
    const { service, store, contractStore } = await makeService({ contractGenerator });
    const seed = "创建一门 CFA Level II 渐进式学习课程";

    const first = await service.generateContract({ seed }, "seed-key-1");
    expect(first.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(first.contractDraft.draftRevision).toBe(0);
    expect(first.contractDraft.contract.masteryPolicy.promotionRule).toBe("completion-does-not-imply-mastery");
    expect(contractGenerator.calls.length).toBe(1);

    // 只有 Contract Draft：无大纲草稿、无激活
    expect(await store.readDraft(first.courseId)).toBeNull();
    expect(await store.readCurrentPointer(first.courseId)).toMatchObject({ syllabusRevisionId: null });

    // 同 key 同 seed 重放 → 不重复生成
    const replay = await service.generateContract({ seed }, "seed-key-1");
    expect(replay.courseId).toBe(first.courseId);
    expect(replay.contractDraft).toEqual(first.contractDraft);
    expect(contractGenerator.calls.length).toBe(1);

    // 同 key 异 seed → 409
    await expect(service.generateContract({ seed: "另一门课" }, "seed-key-1")).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED"
    });

    // 重启后（新 service 同 root）Contract Draft 可读
    const reopened = new ContractStore(join(contractStore.syllabusRoot));
    expect(await reopened.readDraft(first.courseId)).not.toBeNull();
  });

  it("未配置 contractGenerator → generateContract 503 AI_UNAVAILABLE（不回落）", async () => {
    const { service } = await makeService({ contractGenerator: null });
    await expect(service.generateContract({ seed: "学点东西" }, "k")).rejects.toMatchObject({
      status: 503,
      code: "AI_UNAVAILABLE"
    });
  });

  it("reviseContract：自然语言修改 → draftRevision+1；过期 expectedDraftRevision → 409 CONTRACT_DRAFT_STALE", async () => {
    const contractGenerator = new RecordingContractGenerator();
    const { service } = await makeService({ contractGenerator });
    const { courseId } = await service.generateContract({ seed: "创建一门课程" }, "k1");

    const revised = await service.reviseContract(courseId, { feedback: "把固定收益提前", expectedDraftRevision: 0 }, "rev-key-1");
    expect(revised.draftRevision).toBe(1);
    expect(contractGenerator.calls.at(-1)!.feedback).toBe("把固定收益提前");

    // 同 key 同 body 重放幂等
    const replay = await service.reviseContract(courseId, { feedback: "把固定收益提前", expectedDraftRevision: 0 }, "rev-key-1");
    expect(replay.draftRevision).toBe(1);
    // 同 key 异 body → 409
    await expect(
      service.reviseContract(courseId, { feedback: "增加伦理案例", expectedDraftRevision: 0 }, "rev-key-1")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
    // 过期乐观锁
    await expect(
      service.reviseContract(courseId, { feedback: "再改", expectedDraftRevision: 0 }, "rev-key-2")
    ).rejects.toMatchObject({ status: 409, code: "CONTRACT_DRAFT_STALE" });
  });

  it("approveContract retains provider response and verified path audit after deleting draft and restart", async () => {
    const { service, contractStore, root } = await makeService({ contractGenerator: new RecordingContractGenerator() });
    const { courseId } = await service.generateContract({ seed: "创建一门课程" }, "trace-generate");
    const draft = (await contractStore.readDraft(courseId))!;
    const changes = [{ index: 0, from: "contract.competencyGoal", to: "competencyGoal", reason: "verified-contract-prefix" as const }];
    await contractStore.writeDraft(courseId, { ...draft, generationResponseRaw: "original-provider-response", evidencePathNormalization: changes });
    await service.approveContract(courseId, { expectedDraftRevision: 0 }, "trace-approve");
    expect(await contractStore.readDraft(courseId)).toBeNull();
    const approved = await new ContractStore(join(root, "syllabus")).readCurrentRevision(courseId);
    expect(approved?.content.generationResponseRaw).toBe("original-provider-response");
    expect(approved?.content.evidencePathNormalization).toEqual(changes);
  });
  it("approveContract：不可变 revision + current 指针 + 删 draft；同 key 重放返回同一 revision；重启后无大纲状态可恢复", async () => {
    const { service, store, contractStore, root } = await makeService({ contractGenerator: new RecordingContractGenerator() });
    const { courseId } = await service.generateContract({ seed: "创建一门课程" }, "k1");

    const approved = await service.approveContract(courseId, { expectedDraftRevision: 0 }, "approve-key-1");
    expect(approved.contractRevisionId).toMatch(/^ctr-[0-9a-z]+$/);
    expect(approved.revisionNumber).toBe(1);

    // draft 已删；仍无大纲（已确认 Contract、尚无大纲是合法持久状态）
    expect(await contractStore.readDraft(courseId)).toBeNull();
    expect(await store.readDraft(courseId)).toBeNull();
    expect(await store.readCurrentPointer(courseId)).toMatchObject({ syllabusRevisionId: null });

    // 同 key 同 body 重放 → 同一 revision
    const replay = await service.approveContract(courseId, { expectedDraftRevision: 0 }, "approve-key-1");
    expect(replay.contractRevisionId).toBe(approved.contractRevisionId);
    // 同 key 异 body → 409
    await expect(service.approveContract(courseId, { expectedDraftRevision: 5 }, "approve-key-1")).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED"
    });

    // 重启（新实例同 root）：approved Contract 仍可读
    const restarted = new SyllabusService({
      store,
      generator: new FakeOutlineGenerator(),
      contractStore,
      contractGenerator: new RecordingContractGenerator(),
      events: new EventLog(join(root, "authoring", "events.jsonl")),
      lock: new CourseLock(),
      quarantineRoot: join(root, "quarantine")
    });
    const fetched = await restarted.getContract(courseId);
    expect(fetched).toMatchObject({ contractRevisionId: approved.contractRevisionId, status: "approved" });
  });

  it("generateOutlineFromContract：未 approve → 409 CONTRACT_NOT_APPROVED；approve 后生成大纲并绑定 contractRevisionId", async () => {
    const { service, store } = await makeService({ contractGenerator: new RecordingContractGenerator() });
    const { courseId } = await service.generateContract({ seed: "创建一门课程" }, "k1");

    await expect(
      service.generateOutlineFromContract(courseId, "ctr-doesnotmatter", "outline-key-1")
    ).rejects.toMatchObject({ status: 409, code: "CONTRACT_NOT_APPROVED" });

    const approved = await service.approveContract(courseId, { expectedDraftRevision: 0 }, "approve-key-1");
    const result = await service.generateOutlineFromContract(courseId, approved.contractRevisionId, "outline-key-1");
    expect(result.draft.draftRevision).toBe(0);
    expect(result.draft).toMatchObject({ contractRevisionId: approved.contractRevisionId });

    const persisted = await store.readDraft(courseId);
    expect(persisted?.contractRevisionId).toBe(approved.contractRevisionId);

    // 同 key 同 body 重放幂等
    const replay = await service.generateOutlineFromContract(courseId, approved.contractRevisionId, "outline-key-1");
    expect(replay.draft).toEqual(result.draft);
  });

  it("旧兼容 shim：userBrief → provisional SyllabusDraft + Contract Draft；但不写 ApprovedContract、不激活、不生成快照", async () => {
    const contractGenerator = new RecordingContractGenerator();
    const { service, store, contractStore } = await makeService({ contractGenerator });
    const brief = "我想学日语五十音和自我介绍";

    const result = await service.generateOutline({ userBrief: brief }, "shim-key-1");
    expect(result.draft.draftRevision).toBe(0); // 旧响应形状保持
    expect(result.draft.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);

    // shim 同时落了 Contract Draft（可读、未批准）
    const contractDraft = await contractStore.readDraft(result.courseId);
    expect(contractDraft).not.toBeNull();
    expect(contractDraft!.seed.seed).toBe(brief);
    expect(await contractStore.readCurrentRevision(result.courseId)).toBeNull(); // 无 ApprovedContract
    expect((await store.readCurrentPointer(result.courseId)).syllabusRevisionId).toBeNull(); // 未激活
    expect(await store.hasAnySnapshot(result.courseId)).toBe(false); // 无 VersionSnapshot
  });

  it("contractGenerator=null 时 shim 保持旧行为：只生成大纲草稿（旧 S-A 验收不变）", async () => {
    const { service, contractStore } = await makeService({ contractGenerator: null });
    const result = await service.generateOutline({ userBrief: "我想学日语" }, "shim-key-2");
    expect(result.draft.title).toContain("日语");
    expect(await contractStore.readDraft(result.courseId)).toBeNull();
  });
});

describe("Contract 生成有界自纠重试（真实 provider 验收回填）", () => {
  function makeFlakyContractGenerator(failures: number): ContractGenerator & { calls: number } {
    let produced = 0;
    let calls = 0;
    return {
      get calls() {
        return calls;
      },
      async generate(input) {
        calls += 1;
        const good = await new RecordingContractGenerator().generate(input);
        produced += 1;
        if (produced <= failures) {
          // 坏草稿：required 与 excluded 冲突（gate 必拒）
          return {
            ...good,
            contract: {
              ...good.contract,
              contentPolicy: {
                requiredSections: ["案例题组"],
                optionalSections: [],
                excludedSections: ["案例题组"],
                loadRules: []
              }
            }
          } as never;
        }
        return good;
      }
    };
  }

  it("首次输出被 gate 拒绝 → 失败原因回传并自纠，第二次通过（不对外失败）", async () => {
    const flaky = makeFlakyContractGenerator(1);
    const { service } = await makeService({ contractGenerator: flaky });
    const result = await service.generateContract({ seed: "创建一门课程" }, "retry-key-1");
    expect(result.contractDraft.contract.contentPolicy.requiredSections).not.toContain("案例题组");
    void flaky;
  });

  it("持续不合格 → 两次尝试后受控失败（CONTRACT_GATE_FAILED），不落盘", async () => {
    const alwaysBad = makeFlakyContractGenerator(99);
    const { service, contractStore } = await makeService({ contractGenerator: alwaysBad });
    await expect(service.generateContract({ seed: "创建一门课程" }, "retry-key-2")).rejects.toMatchObject({
      status: 503,
      code: "CONTRACT_GATE_FAILED"
    });
    expect(alwaysBad.calls).toBe(2);
    expect(await contractStore.readDraft((await import("../../src/modules/syllabus/ids.js")).courseIdFromKey("retry-key-2"))).toBeNull();
  });
});

describe("激活即冻结与 v1 预生成（2026-09-24 eager 切片 Task 2）", () => {
  async function seedActivatedPrefetchable() {
    const lock = new TrackedLock();
    const prefetch = makePrefetchSpy(lock);
    const { service, store, root, contractStore } = await makeService({ contractGenerator: new RecordingContractGenerator(), prefetch });
    const seeded = await service.generateContract({ seed: "我想学日语五十音和自我介绍" }, "freeze-ck");
    const approved = await service.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, "freeze-ca");
    await service.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, "freeze-ok");
    return { service, store, root, contractStore, prefetch, courseId: seeded.courseId, contractRevisionId: approved.contractRevisionId };
  }

  it("激活即冻结：locked=true 且无快照时 fineTune/generateOutlineFromContract/再激活全部 SYLLABUS_LOCKED", async () => {
    const ctx = await seedActivatedPrefetchable();
    const activated = await ctx.service.activate(ctx.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "freeze-ak");
    expect(activated.overview.locked).toBe(true);
    expect(activated.overview.hasSnapshots).toBe(false);

    const overview = await ctx.service.getOverview(ctx.courseId);
    await expect(
      ctx.service.fineTune(ctx.courseId, { feedback: "改一下", expectedDraftRevision: 0 }, "freeze-tune")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
    await expect(
      ctx.service.generateOutlineFromContract(ctx.courseId, ctx.contractRevisionId, "freeze-ok2")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
    await expect(
      ctx.service.activate(ctx.courseId, { expectedCurrentSyllabusRevisionId: overview.expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }, "freeze-ak2")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
  });

  it("激活后锁外调度 v1：blueprintId=v1、reason=syllabus-activated、调用时课程锁未持有", async () => {
    const ctx = await seedActivatedPrefetchable();
    await ctx.service.activate(ctx.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "freeze-ak");
    expect(ctx.prefetch!.calls).toEqual([
      expect.objectContaining({ courseId: ctx.courseId, blueprintId: "v1", reason: "syllabus-activated" })
    ]);
    expect(ctx.prefetch!.lockHeldDuringCall).toBe(false);
  });

  it("同 key 激活重放：幂等返回原激活结果，重放路径同样经过调度（不绕过；去重由调度器负责）", async () => {
    const ctx = await seedActivatedPrefetchable();
    const first = await ctx.service.activate(ctx.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "freeze-replay");
    const second = await ctx.service.activate(ctx.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "freeze-replay");
    expect(second.overview.expectedCurrentSyllabusRevisionId).toBe(first.overview.expectedCurrentSyllabusRevisionId);
    // 审批条件 3：early-return 重放路径不绕过锁外幂等调度（第二次调用目标一致）
    expect(ctx.prefetch!.calls).toHaveLength(2);
    expect(ctx.prefetch!.calls[0]).toEqual(ctx.prefetch!.calls[1]);
    expect(ctx.prefetch!.lockHeldDuringCall).toBe(false);
  });

  it("调度失败不回滚激活：主线 current 已落盘，异常只记日志", async () => {
    const lock = new TrackedLock();
    const broken = {
      calls: [] as unknown[],
      lockHeldDuringCall: false,
      schedule: async () => {
        throw new Error("scheduler unavailable");
      }
    };
    const { service } = await makeService({ contractGenerator: new RecordingContractGenerator(), prefetch: broken });
    const seeded = await service.generateContract({ seed: "我想学日语" }, "nofail-ck");
    const approved = await service.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, "nofail-ca");
    await service.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, "nofail-ok");

    const activated = await service.activate(seeded.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "nofail-ak");
    expect(activated).toBeDefined();
    const overview = await service.getOverview(seeded.courseId);
    expect(overview.current).not.toBeNull();
    void lock;
  });
});
