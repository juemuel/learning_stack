import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import type { ContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import type { OutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeApp(options: { outline?: OutlineGenerator | null; contract?: ContractGenerator | null } = {}) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "syllabus-routes-"));
  tempRoots.push(runtimeRoot);
  const app = await buildServer({
    catalog: createFakeCatalog(),
    runtimeRoot,
    // 测试默认显式注入 Fake（离线、确定性）；显式 null 用于 AI_UNAVAILABLE 用例
    outlineGenerator: options.outline === undefined ? new FakeOutlineGenerator() : options.outline,
    contractGenerator: options.contract === undefined ? new FakeContractGenerator() : options.contract
  });
  return { app, runtimeRoot };
}

async function generate(app: Awaited<ReturnType<typeof makeApp>>["app"], key: string, userBrief = "我想学日语五十音和自我介绍") {
  return app.inject({ method: "POST", url: "/api/authoring/syllabus/generate", headers: { "idempotency-key": key }, payload: { userBrief } });
}

describe("syllabus routes", () => {
  it("generate 携带超过 4 条 references → 400（HTTP 边界有界）", async () => {
    const { app } = await makeApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/authoring/syllabus/generate",
      headers: { "idempotency-key": "ref-limit" },
      payload: { userBrief: "学习主题", references: Array.from({ length: 5 }, (_, index) => ({ label: `r-${index}`, content: "x" })) }
    });
    expect(response.statusCode).toBe(400);
  });

  it("generate 携带合法 references → 201（参考资料随请求进入生成链路）", async () => {
    const { app } = await makeApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/authoring/syllabus/generate",
      headers: { "idempotency-key": "ref-ok" },
      payload: { userBrief: "学习主题", references: [{ label: "outline", content: "official topics" }] }
    });
    expect(response.statusCode).toBe(201);
  });

  it("generate 201 + 同 key 幂等重放 + 库行 1 条；缺 key 400", async () => {
    const { app } = await makeApp();
    const res = await generate(app, "g1");
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(body.draft.draftRevision).toBe(0);

    const replay = await generate(app, "g1");
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(body);

    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.statusCode).toBe(200);
    expect(lib.json().courses).toHaveLength(1);
    expect(lib.json().courses[0]).toMatchObject({ courseId: body.courseId, state: "draft" });

    const noKey = await app.inject({ method: "POST", url: "/api/authoring/syllabus/generate", payload: { userBrief: "x" } });
    expect(noKey.statusCode).toBe(400);
    expect(noKey.json().code).toBe("IDEMPOTENCY_KEY_REUSED");
    await app.close();
  });

  it("未配置生成器（outlineGenerator=null）→ generate 503 AI_UNAVAILABLE（不静默回落模板）", async () => {
    const { app } = await makeApp({ outline: null });
    const res = await generate(app, "g-noai", "我想学日语");
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("AI_UNAVAILABLE");
    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.json().courses).toHaveLength(0); // 未建课程
    await app.close();
  });

  it("请求体非法 → 400 INVALID_DRAFT（非 500）；非法 courseId 字符集 → 404 COURSE_NOT_FOUND", async () => {
    const { app } = await makeApp();
    const bad = await app.inject({ method: "POST", url: "/api/authoring/syllabus/generate", headers: { "idempotency-key": "g2" }, payload: {} });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe("INVALID_DRAFT");

    const badPath = await app.inject({ method: "GET", url: "/api/authoring/courses/Not_Good/syllabus" });
    expect(badPath.statusCode).toBe(404);
    expect(badPath.json().code).toBe("COURSE_NOT_FOUND");
    await app.close();
  });

  it("overview GET + fineTune happy（draftRevision 1、反馈并入、PUT 必带 key）+ 过期乐观锁 409 DRAFT_STALE + 同 key 重放", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g3");
    const courseId = gen.json().courseId;

    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().draft.draftRevision).toBe(0);

    // PUT 缺 key → 400
    const noKey = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, payload: { feedback: "x", expectedDraftRevision: 0 } });
    expect(noKey.statusCode).toBe(400);

    const stale = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "x", expectedDraftRevision: 5 } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("DRAFT_STALE");

    const tuned = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "请多安排口语练习", expectedDraftRevision: 0 } });
    expect(tuned.statusCode).toBe(200);
    expect(tuned.json().draft.draftRevision).toBe(1);
    expect(tuned.json().draft.description).toContain("请多安排口语练习");

    // 同 key 同 body 重放（响应丢失重试）→ 200、draftRevision 仍 1
    const replay = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "请多安排口语练习", expectedDraftRevision: 0 } });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().draft.draftRevision).toBe(1);

    // 同 key 异 body → 409
    const reused = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "别的", expectedDraftRevision: 0 } });
    expect(reused.statusCode).toBe(409);
    expect(reused.json().code).toBe("IDEMPOTENCY_KEY_REUSED");

    const after = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(after.json().draft.draftRevision).toBe(1);
    await app.close();
  });

  it("activate 完成闭环（draft 删除 / current 生效）；过期令牌再激活 → 409 SYLLABUS_CHANGED", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g4");
    const courseId = gen.json().courseId;

    const act = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a1" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    expect(act.statusCode).toBe(200);
    const current = act.json().overview.current;
    expect(current.revisionNumber).toBe(1);
    expect(act.json().overview.draft).toBeNull();

    const genB = await generate(app, "g5", "我想学英语");
    const courseIdB = genB.json().courseId;
    await app.inject({ method: "POST", url: `/api/authoring/courses/${courseIdB}/syllabus/activate`, headers: { "idempotency-key": "a2" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    const changed = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseIdB}/syllabus/activate`, headers: { "idempotency-key": "a3" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    expect(changed.statusCode).toBe(409);
    expect(changed.json().code).toBe("SYLLABUS_LOCKED"); // 2026-09-24 冻结：再激活统一拒绝

    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.json().courses).toHaveLength(2);
    expect(lib.json().courses.map((row: { state: string }) => row.state)).toEqual(["activated", "activated"]);
    await app.close();
  });

  it("激活后不可 fork 重激活（HTTP 全链，2026-09-24 冻结）：微调与再激活均 409 SYLLABUS_LOCKED", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g6");
    const courseId = gen.json().courseId;

    const act1 = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a6a" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    const syl1 = act1.json().overview.current.syllabusRevisionId;

    const tuned = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t6" }, payload: { feedback: "请增加复习环节", expectedDraftRevision: 0 } });
    expect(tuned.statusCode).toBe(409);
    expect(tuned.json().code).toBe("SYLLABUS_LOCKED");

    const act2 = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a6b" }, payload: { expectedCurrentSyllabusRevisionId: syl1, expectedDraftRevision: 0 } });
    expect(act2.statusCode).toBe(409);
    expect(act2.json().code).toBe("SYLLABUS_LOCKED");
    await app.close();
  });
});

describe("contract routes（Task 3：seed → draft → revise → approve → outline）", () => {
  it("POST /api/authoring/contract/generate 只保存 Contract Draft；缺 key 400；缺 seed 400", async () => {
    const { app } = await makeApp();
    const noKey = await app.inject({ method: "POST", url: "/api/authoring/contract/generate", payload: { seed: "创建一门课程" } });
    expect(noKey.statusCode).toBe(400);

    const noSeed = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "c-no-seed" },
      payload: {}
    });
    expect(noSeed.statusCode).toBe(400);

    const ok = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "c-ok" },
      payload: { seed: "创建一门 CFA Level II 课程" }
    });
    expect(ok.statusCode).toBe(201);
    const body = ok.json();
    expect(body.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(body.contractDraft.contract.interactionPolicy.pacing).toBe("stepwise");

    // 只落 Contract Draft：overview 中无大纲 draft
    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${body.courseId}/syllabus` });
    expect(overview.json().draft).toBeNull();
  });

  it("GET contract：draft 可读（重启语义由存储保证）；approve 后返回 approved 形状", async () => {
    const { app } = await makeApp();
    const generated = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "c-get" },
      payload: { seed: "创建一门课程" }
    });
    const { courseId } = generated.json();

    const draftView = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/contract` });
    expect(draftView.statusCode).toBe(200);
    expect(draftView.json()).toMatchObject({ courseId, status: "draft", draftRevision: 0 });

    const approved = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/contract/approve`,
      headers: { "idempotency-key": "c-approve" },
      payload: { expectedDraftRevision: 0 }
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toMatchObject({ courseId, status: "approved" });
    expect(approved.json().contractRevisionId).toMatch(/^ctr-[0-9a-z]+$/);

    const afterApprove = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/contract` });
    expect(afterApprove.json()).toMatchObject({ status: "approved" });
  });

  it("PUT contract 自然语言修改 → draftRevision 1；未 approve 时正式大纲生成 409 CONTRACT_NOT_APPROVED", async () => {
    const { app } = await makeApp();
    const generated = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "c-rev" },
      payload: { seed: "创建一门课程" }
    });
    const { courseId } = generated.json();

    const revised = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/contract`,
      headers: { "idempotency-key": "c-revise" },
      payload: { feedback: "把固定收益提前", expectedDraftRevision: 0 }
    });
    expect(revised.statusCode).toBe(200);
    expect(revised.json()).toMatchObject({ draftRevision: 1 });

    const notApproved = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/generate`,
      headers: { "idempotency-key": "c-outline-early" },
      payload: { contractRevisionId: "ctr-0123456789abcdef" }
    });
    expect(notApproved.statusCode).toBe(409);
    expect(notApproved.json()).toMatchObject({ code: "CONTRACT_NOT_APPROVED" });
  });

  it("approve 后 POST syllabus/generate（contractRevisionId）→ 201 大纲草稿且绑定 revision", async () => {
    const { app } = await makeApp();
    const generated = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "c-flow" },
      payload: { seed: "创建一门课程" }
    });
    const { courseId } = generated.json();
    const approved = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/contract/approve`,
      headers: { "idempotency-key": "c-approve2" },
      payload: { expectedDraftRevision: 0 }
    });
    const { contractRevisionId } = approved.json();

    const outline = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/generate`,
      headers: { "idempotency-key": "c-outline" },
      payload: { contractRevisionId }
    });
    expect(outline.statusCode).toBe(201);
    expect(outline.json().draft).toMatchObject({ contractRevisionId });
  });

  it("contractGenerator=null → contract/generate 503 AI_UNAVAILABLE；旧 shim 不受影响", async () => {
    const { app } = await makeApp({ contract: null });
    const unavailable = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "c-unavail" },
      payload: { seed: "创建一门课程" }
    });
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.json()).toMatchObject({ code: "AI_UNAVAILABLE" });

    const legacy = await generate(app, "shim-still-works");
    expect(legacy.statusCode).toBe(201);
  });
});
