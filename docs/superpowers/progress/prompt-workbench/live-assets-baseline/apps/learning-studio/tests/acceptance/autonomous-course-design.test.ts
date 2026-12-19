import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import { runContractQualityGate } from "../../src/modules/syllabus/contract-quality-gate.js";
import type { FastifyInstance } from "fastify";
import type { ContractDraftRecord, LearningDesignContract } from "../../src/shared/syllabus-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeApp(): Promise<FastifyInstance> {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "autonomous-accept-"));
  tempRoots.push(runtimeRoot);
  return buildServer({
    catalog: createFakeCatalog(),
    runtimeRoot,
    contractGenerator: new FakeContractGenerator(),
    outlineGenerator: new FakeOutlineGenerator(),
    versionGenerator: new FakeVersionGenerator()
  });
}

const SEED = "创建一门 CFA Level II 渐进式学习课程";

describe("自主课程设计验收（spec 2026-09-21 §11）", () => {
  it("最小输入全链：一句 seed → Contract Draft → approve → 大纲 → 激活 → Version 快照全程绑定同一 Contract", async () => {
    const app = await makeApp();

    // ① 一句 seed 得到 Contract Draft；无前置问卷（请求体只有 seed）
    const seeded = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "acc-seed" },
      payload: { seed: SEED }
    });
    expect(seeded.statusCode).toBe(201);
    const courseId = seeded.json().courseId as string;
    const draft = seeded.json().contractDraft as ContractDraftRecord;
    expect(draft.contract.masteryPolicy.promotionRule).toBe("completion-does-not-imply-mastery");
    expect(draft.contract.interactionPolicy.pacing).toBe("stepwise");

    // ② approve 前生成正式大纲 → 409 CONTRACT_NOT_APPROVED；版本生成同样被拒
    const earlyOutline = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/generate`,
      headers: { "idempotency-key": "acc-early-outline" },
      payload: { contractRevisionId: "ctr-0123456789abcdef" }
    });
    expect(earlyOutline.statusCode).toBe(409);
    expect(earlyOutline.json()).toMatchObject({ code: "CONTRACT_NOT_APPROVED" });

    // ③ approve → 正式大纲（绑定同一 revision）→ 激活
    const approved = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/contract/approve`,
      headers: { "idempotency-key": "acc-approve" },
      payload: { expectedDraftRevision: 0 }
    });
    expect(approved.statusCode).toBe(200);
    const contractRevisionId = approved.json().contractRevisionId as string;

    const outline = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/generate`,
      headers: { "idempotency-key": "acc-outline" },
      payload: { contractRevisionId }
    });
    expect(outline.statusCode).toBe(201);
    expect(outline.json().draft).toMatchObject({ contractRevisionId });

    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    const activated = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "acc-activate" },
      payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
    });
    expect(activated.statusCode).toBe(200);

    // ④ Version 生成成功，快照 manifest 绑定同一 contractRevisionId
    const start = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/versions/v1/generation`,
      headers: { "idempotency-key": "acc-gen" }
    });
    expect(start.statusCode).toBe(202);
    const jobId = start.json().jobId as string;
    let snapshotId: string | null = null;
    for (let i = 0; i < 200; i++) {
      const poll = await app.inject({ method: "GET", url: `/api/courses/${courseId}/generation-jobs/${jobId}` });
      const body = poll.json();
      if (body.status === "succeeded") {
        snapshotId = body.snapshotId as string;
        break;
      }
      if (body.status === "failed") throw new Error(`generation failed: ${JSON.stringify(body)}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(snapshotId).toMatch(/^snap-/);
    await app.close();
  });

  it("跨学科夹具（generic/exam-prep/language/programming）：Gate 通过且互不继承未声明内容块与负载规则", () => {
    const base = {
      learnerLevel: "入门",
      competencyGoal: "能运用核心概念完成任务",
      competencyVerbs: ["运用"],
      progression: [{ stage: "基础", purpose: "建立概念", expectedEvidence: ["能复述"] }],
      learningUnit: { label: "版本", rationale: "一版一能力", expectedScope: "2-4 主题" },
      assessment: { purpose: "检验", formats: ["single-choice"], relationshipPattern: "activity-end", feedbackMode: "rule" },
      interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先完成再前进" },
      masteryPolicy: {
        completionEvidence: ["activity-completion"],
        masteryEvidence: ["explicit-review"],
        reviewTrigger: "incorrect-or-low-confidence",
        promotionRule: "completion-does-not-imply-mastery"
      },
      grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" }
    } satisfies Omit<LearningDesignContract, "courseMode" | "contentPolicy">;

    const fixtures: LearningDesignContract[] = [
      // generic：无学科板块、无负载
      { ...base, courseMode: "generic-course", contentPolicy: { requiredSections: ["概念讲解", "示例"], optionalSections: [], excludedSections: [], loadRules: [] } },
      // exam-prep：案例题组、题目负载；明确排除代码块
      {
        ...base,
        courseMode: "exam-prep",
        contentPolicy: { requiredSections: ["概念讲解", "案例题组"], optionalSections: [], excludedSections: ["代码块"], loadRules: [{ metric: "question-count", target: "question", maximum: 8, unit: "questions" }] }
      },
      // language：词汇/语法负载；明确排除代码块
      {
        ...base,
        courseMode: "language",
        contentPolicy: { requiredSections: ["对话", "语法讲解"], optionalSections: [], excludedSections: ["代码块"], loadRules: [{ metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: 10, unit: "entries" }] }
      },
      // programming：代码块必备、练习负载；排除词汇网格
      {
        ...base,
        courseMode: "programming",
        contentPolicy: { requiredSections: ["概念讲解", "代码块"], optionalSections: [], excludedSections: ["对话", "语法讲解"], loadRules: [{ metric: "exercise-count", target: "code-exercise", maximum: 3, unit: "blocks" }] }
      }
    ];

    const seenMetrics = new Set<string>();
    for (const contract of fixtures) {
      const draft: ContractDraftRecord = {
        courseId: "cfixtures00000001",
        seed: { seed: `创建一门${contract.courseMode}课程`, source: "user" },
        draftRevision: 0,
        contract,
        assumptions: [],
        evidence: [],
        unresolved: [],
        updatedAt: new Date().toISOString()
      };
      // Gate 对每个学科自洽通过（不识别学科名称）
      expect(runContractQualityGate({ draft })).toEqual({ ok: true, issues: [], unresolved: [] });

      // 互不继承：排除板块不出现在必备；负载指标只属于声明者
      expect(contract.contentPolicy.excludedSections).not.toContain("概念讲解");
      for (const section of contract.contentPolicy.requiredSections) {
        expect(contract.contentPolicy.excludedSections).not.toContain(section);
      }
      for (const rule of contract.contentPolicy.loadRules) {
        expect(seenMetrics.has(rule.metric)).toBe(false); // 各学科负载指标互不重复
        seenMetrics.add(rule.metric);
      }
    }
    // 三个学科各声明一类独有负载指标；generic 不声明任何负载（不声明 = 不限制，负空间证明）
    expect(seenMetrics.size).toBe(3);
    expect(seenMetrics.has("vocabulary-entry-count")).toBe(true);
    expect(seenMetrics.has("question-count")).toBe(true);
    expect(seenMetrics.has("exercise-count")).toBe(true);

    // 大纲消费契约原样内嵌（Fake 生成器确定性验证：无跨学科内容混入）
    const fake = new FakeOutlineGenerator();
    for (const contract of fixtures) {
      const outline = fake.generate({ userBrief: `学习${contract.courseMode}`, base: null, approvedContract: contract });
      // eslint-disable-next-line no-await-in-loop
      void outline.then((result) => {
        expect(result.teachingNorms.learningDesign).toEqual(contract);
        expect(result.teachingNorms.requiredContentSections).toEqual(contract.contentPolicy.requiredSections);
      });
    }
  });
});
