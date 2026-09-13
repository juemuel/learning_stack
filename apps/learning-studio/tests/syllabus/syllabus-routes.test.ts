import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import type { OutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeApp(options: { outline?: OutlineGenerator | null } = {}) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "syllabus-routes-"));
  tempRoots.push(runtimeRoot);
  const app = await buildServer({
    catalog: createFakeCatalog(),
    runtimeRoot,
    // 测试默认显式注入 Fake（离线、确定性）；显式 null 用于 AI_UNAVAILABLE 用例
    outlineGenerator: options.outline === undefined ? new FakeOutlineGenerator() : options.outline
  });
  return { app };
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
    expect(changed.json().code).toBe("SYLLABUS_CHANGED");

    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.json().courses).toHaveLength(2);
    expect(lib.json().courses.map((row: { state: string }) => row.state)).toEqual(["activated", "activated"]);
    await app.close();
  });

  it("无快照阶段 fork 重激活（HTTP 全链）：rev-1 → 微调（带 key）→ rev-2（base=rev-1）", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g6");
    const courseId = gen.json().courseId;

    const act1 = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a6a" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    const syl1 = act1.json().overview.current.syllabusRevisionId;

    const tuned = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t6" }, payload: { feedback: "请增加复习环节", expectedDraftRevision: 0 } });
    expect(tuned.json().draft.draftRevision).toBe(1);

    const act2 = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a6b" }, payload: { expectedCurrentSyllabusRevisionId: syl1, expectedDraftRevision: 1 } });
    expect(act2.statusCode).toBe(200);
    expect(act2.json().overview.current.revisionNumber).toBe(2);
    expect(act2.json().overview.current.baseSyllabusRevisionId).toBe(syl1);
    await app.close();
  });
});
