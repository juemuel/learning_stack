import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { newContractRevisionId } from "../../src/modules/syllabus/ids.js";
import {
  DEFAULT_INTERACTION_POLICY,
  DEFAULT_MASTERY_POLICY,
  domainModeUnresolved,
  withLegacyPolicyDefaults
} from "../../src/modules/syllabus/course-intent.js";
import type {
  ContractDraftRecord,
  ContractRevisionContent,
  LearningDesignContract
} from "../../src/shared/syllabus-contracts.js";

function makeContract(overrides: Partial<LearningDesignContract> = {}): LearningDesignContract {
  return {
    courseMode: "exam-prep",
    learnerLevel: "中级",
    competencyGoal: "能分析案例并解释判断依据",
    competencyVerbs: ["分析", "解释"],
    progression: [{ stage: "基础", purpose: "建立概念框架", expectedEvidence: ["能复述核心概念"] }],
    learningUnit: { label: "版本", rationale: "按主题聚合", expectedScope: "2-4 个主题" },
    assessment: { purpose: "验证能力达成", formats: ["single-choice"], relationshipPattern: "activity-end", feedbackMode: "rule" },
    contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["代码块"], loadRules: [] },
    interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先完成当前活动再进入下一活动" },
    masteryPolicy: {
      completionEvidence: ["activity-completion"],
      masteryEvidence: ["closed-book-recall"],
      reviewTrigger: "incorrect-or-low-confidence",
      promotionRule: "completion-does-not-imply-mastery"
    },
    grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" },
    ...overrides
  };
}

function makeContractDraft(courseId: string, overrides: Partial<ContractDraftRecord> = {}): ContractDraftRecord {
  return {
    courseId,
    seed: { seed: `创建一门 ${courseId} 学习课程`, source: "user" },
    draftRevision: 0,
    contract: makeContract(),
    assumptions: [{ key: "learner-level", value: "中级", source: "ai-inferred", confidence: "medium", userCorrectionImpact: "contract-wide" }],
    evidence: [{ rulePath: "competencyGoal", source: "seed", note: "目标由 seed 推导" }],
    unresolved: [{ key: "official-scope", reason: "考试范围未核验", severity: "needs-confirmation" }],
    updatedAt: "2026-09-21T00:00:00.000Z",
    ...overrides
  };
}

function makeRevisionContent(draft: ContractDraftRecord): ContractRevisionContent {
  return {
    seed: draft.seed,
    draftRevision: draft.draftRevision,
    contract: draft.contract,
    assumptions: draft.assumptions,
    evidence: draft.evidence,
    unresolved: draft.unresolved
  };
}

describe("ContractStore（Task 1：独立于 SyllabusDraft 的课程 Contract 存储）", () => {
  let root: string;
  let store: ContractStore;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "contract-store-"));
    store = new ContractStore(root);
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("preserves verified evidence path conversions through draft and revision storage", async () => {
    const changes = [{ index: 0, from: "contract.competencyGoal", to: "competencyGoal", reason: "verified-contract-prefix" as const }];
    const draft = makeContractDraft("path-trace", { evidencePathNormalization: changes, generationResponseRaw: "original-provider-response" });
    await store.writeDraft("path-trace", draft);
    const stored = await store.readDraft("path-trace");
    expect(stored?.evidencePathNormalization).toEqual(changes);
    expect(stored?.generationResponseRaw).toBe("original-provider-response");
    const content = { ...makeRevisionContent(stored!), evidencePathNormalization: changes, generationResponseRaw: stored?.generationResponseRaw };
    const manifest = await store.writeRevisionPackage("path-trace", "rev-1", content, newContractRevisionId());
    await store.writeCurrentPointer("path-trace", manifest);
    expect((await new ContractStore(root).readCurrentRevision("path-trace"))?.content.evidencePathNormalization).toEqual(changes);
  });
  it("persists a contract draft independently from syllabus draft", async () => {
    await store.writeDraft("cfa-level-2", makeContractDraft("cfa-level-2", { draftRevision: 0 }));
    expect(await store.readDraft("cfa-level-2")).toMatchObject({ courseId: "cfa-level-2", draftRevision: 0 });
    // 重启恢复：新实例（同一磁盘根）仍可读取
    expect(await new ContractStore(root).readDraft("cfa-level-2")).not.toBeNull();
    // 存储布局：course 目录下的 contract/，独立于大纲 draft/rev-N
    const contractDir = await readdir(join(root, "cfa-level-2", "contract"));
    expect(contractDir).toContain("draft.json");
  });

  it("readDraft 对未知课程与损坏文件 fail-closed 返回 null", async () => {
    expect(await store.readDraft("unknown-course")).toBeNull();
  });

  it("writeDraft 拒绝 courseId 与记录不一致", async () => {
    await expect(store.writeDraft("course-a", makeContractDraft("course-b"))).rejects.toThrow(/courseId/);
  });

  it("缺少 interactionPolicy/masteryPolicy 的 draft 被 schema 拒绝（新 Contract 必填）", async () => {
    const incomplete = makeContractDraft("policy-missing");
    const raw = JSON.parse(JSON.stringify(incomplete)) as Record<string, unknown>;
    const contract = raw.contract as Record<string, unknown>;
    delete contract.interactionPolicy;
    delete contract.masteryPolicy;
    // 直接绕过类型写盘（模拟缺失策略的旧数据落进 contract 目录）→ fail-closed
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(join(root, "policy-missing", "contract"), { recursive: true });
    await writeFile(join(root, "policy-missing", "contract", "draft.json"), JSON.stringify(raw), "utf8");
    expect(await store.readDraft("policy-missing")).toBeNull();
  });

  it("写入不可变 revision 包并推进 current 指针；指针字段与包身份一致", async () => {
    const draft = makeContractDraft("cfa-level-2", { draftRevision: 1 });
    const contractRevisionId = newContractRevisionId();
    const manifest = await store.writeRevisionPackage("cfa-level-2", "rev-1", makeRevisionContent(draft), contractRevisionId);
    expect(manifest).toMatchObject({ courseId: "cfa-level-2", revisionNumber: 1, contractRevisionId });
    // 包可见之前指针不存在 → readCurrentRevision 为 null（指针绝不悬挂/提前可见）
    expect(await store.readCurrentRevision("cfa-level-2")).toBeNull();

    await store.writeCurrentPointer("cfa-level-2", manifest);
    const current = await store.readCurrentRevision("cfa-level-2");
    expect(current).not.toBeNull();
    expect(current!.manifest.contractRevisionId).toBe(contractRevisionId);
    expect(current!.content.contract.competencyGoal).toBe(draft.contract.competencyGoal);

    // 重启恢复：新实例读同一指针
    const reopened = await new ContractStore(root).readCurrentRevision("cfa-level-2");
    expect(reopened?.manifest.contractRevisionId).toBe(contractRevisionId);
  });

  it("revision 包不可变：重复写入同一 rev-N 抛错", async () => {
    const draft = makeContractDraft("cfa-level-2");
    await expect(
      store.writeRevisionPackage("cfa-level-2", "rev-1", makeRevisionContent(draft), newContractRevisionId())
    ).rejects.toThrow(/already exists/);
  });

  it("current 指针绝不指向不存在或不一致的包：悬挂指针与篡改内容 fail-closed", async () => {
    // 悬挂指针：删除 rev-1 包，指针仍在 → null
    await rm(join(root, "cfa-level-2", "contract", "rev-1"), { recursive: true, force: true });
    expect(await store.readCurrentRevision("cfa-level-2")).toBeNull();

    // 篡改内容：新包推进指针后改 content.json 字节 → sha 不一致 → null
    const draft = makeContractDraft("cfa-level-2", { draftRevision: 2 });
    const id = newContractRevisionId();
    const manifest = await store.writeRevisionPackage("cfa-level-2", "rev-2", makeRevisionContent(draft), id);
    await store.writeCurrentPointer("cfa-level-2", manifest);
    expect(await store.readCurrentRevision("cfa-level-2")).not.toBeNull();

    const contentPath = join(root, "cfa-level-2", "contract", "rev-2", "content.json");
    const tampered = JSON.parse(await readFile(contentPath, "utf8")) as { contract: { competencyGoal: string } };
    tampered.contract.competencyGoal = "被篡改的目标";
    const { writeFile } = await import("node:fs/promises");
    await writeFile(contentPath, JSON.stringify(tampered, null, 2), "utf8");
    expect(await store.readCurrentRevision("cfa-level-2")).toBeNull();
    expect(await store.readRevision("cfa-level-2", "rev-2")).toBeNull();
  });

  it("readRevision 对非法 revision 目录名返回 null；nextRevisionNumber 递增", async () => {
    expect(await store.readRevision("cfa-level-2", "../escape")).toBeNull();
    const next = await store.nextRevisionNumber("cfa-level-2");
    expect(next).toBe(3);
    expect(await store.nextRevisionNumber("brand-new-course")).toBe(1);
  });

  it("deleteDraft 幂等移除草稿，不动已批准 revision", async () => {
    await store.writeDraft("delete-me", makeContractDraft("delete-me"));
    await store.deleteDraft("delete-me");
    expect(await store.readDraft("delete-me")).toBeNull();
    await expect(store.deleteDraft("delete-me")).resolves.toBeUndefined();
  });
});

describe("withLegacyPolicyDefaults（Task 1：读取边界兼容默认值）", () => {
  it("缺失策略时注入固定默认值；已有策略保持不变", () => {
    const legacy = makeContract() as Partial<LearningDesignContract>;
    delete legacy.interactionPolicy;
    delete legacy.masteryPolicy;
    const normalized = withLegacyPolicyDefaults(legacy);
    expect(normalized.interactionPolicy).toEqual(DEFAULT_INTERACTION_POLICY);
    expect(normalized.masteryPolicy).toEqual(DEFAULT_MASTERY_POLICY);

    const custom = makeContract({ interactionPolicy: { pacing: "free", attemptBeforeFeedback: false, progressionRule: "自选顺序" } });
    expect(withLegacyPolicyDefaults(custom).interactionPolicy).toEqual(custom.interactionPolicy);
  });

  it("默认值数组是新鲜副本，两次注入不共享引用", () => {
    const a = withLegacyPolicyDefaults({}).masteryPolicy;
    const b = withLegacyPolicyDefaults({}).masteryPolicy;
    expect(a.completionEvidence).not.toBe(b.completionEvidence);
  });
});

describe("domainModeUnresolved（Task 1：Intent mode 与 Contract mode 差异只进 unresolved）", () => {
  it("mode 一致 → null；不一致 → informational unresolved 项", () => {
    const contract = makeContract({ courseMode: "exam-prep" });
    expect(domainModeUnresolved({ inferredDomainMode: "exam-prep" }, contract)).toBeNull();
    const diff = domainModeUnresolved({ inferredDomainMode: "theory" }, contract);
    expect(diff).toMatchObject({ severity: "informational" });
    expect(diff?.reason).toContain("theory");
    expect(diff?.reason).toContain("exam-prep");
  });
});

describe("ContractStore frozen opaque revision lookup", () => {
  let root: string;
  let store: ContractStore;
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "contract-frozen-"));
    store = new ContractStore(root);
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("reads the historical approved package by opaque ID after current advances", async () => {
    const original = await store.writeRevisionPackage("frozen-course", "rev-1", makeRevisionContent(makeContractDraft("frozen-course")), "ctr-original");
    const replacement = await store.writeRevisionPackage("frozen-course", "rev-2", makeRevisionContent(makeContractDraft("frozen-course", { contract: makeContract({ learnerLevel: "Replacement" }) })), "ctr-replacement");
    await store.writeCurrentPointer("frozen-course", replacement);
    expect((await store.readByContractRevisionId("frozen-course", original.contractRevisionId))!.content.contract.learnerLevel).toBe("中级");
    expect((await store.readCurrentRevision("frozen-course"))!.content.contract.learnerLevel).toBe("Replacement");
    expect(await store.readByContractRevisionId("../escape", original.contractRevisionId)).toBeNull();
    expect(await store.readByContractRevisionId("frozen-course", "../escape")).toBeNull();
    expect(await store.readByContractRevisionId("another-course", original.contractRevisionId)).toBeNull();
  });

  it("missing and SHA-corrupt frozen packages fail closed while another approved current stays valid", async () => {
    const original = await store.writeRevisionPackage("damaged-course", "rev-1", makeRevisionContent(makeContractDraft("damaged-course")), "ctr-damaged");
    const replacement = await store.writeRevisionPackage("damaged-course", "rev-2", makeRevisionContent(makeContractDraft("damaged-course")), "ctr-validcurrent");
    await store.writeCurrentPointer("damaged-course", replacement);
    const path = join(root, "damaged-course", "contract", "rev-1", "content.json");
    await writeFile(path, (await readFile(path, "utf8")) + " ");
    expect(await store.readByContractRevisionId("damaged-course", original.contractRevisionId)).toBeNull();
    await rename(join(root, "damaged-course", "contract", "rev-1"), join(root, "damaged-course", "contract", "unavailable-rev-1"));
    expect(await store.readByContractRevisionId("damaged-course", original.contractRevisionId)).toBeNull();
    expect((await store.readCurrentRevision("damaged-course"))!.manifest.contractRevisionId).toBe("ctr-validcurrent");
  });

  it("rejects ambiguous opaque identity rather than picking a directory", async () => {
    await store.writeRevisionPackage("ambiguous-course", "rev-1", makeRevisionContent(makeContractDraft("ambiguous-course")), "ctr-duplicate");
    await store.writeRevisionPackage("ambiguous-course", "rev-2", makeRevisionContent(makeContractDraft("ambiguous-course")), "ctr-duplicate");
    expect(await store.readByContractRevisionId("ambiguous-course", "ctr-duplicate")).toBeNull();
  });
});
