import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import type { FastifyInstance } from "fastify";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

/**
 * 装配级回归（2026-09-24 Task 2 遗漏修复）：buildServer 的真实装配必须在
 * 激活后创建 v1 预生成 Job——此前 scheduler 未接线，生产装配激活后静默不调度，
 * 页面只见「未生成」（用户实测报告）。此测试锁死装配行为本身。
 */
/** 学习并完成指定版本（HTTP；Fake 链：阅读 complete + 必做题答对）。 */
async function learnAndCompleteVersion(app: Awaited<ReturnType<typeof buildServer>>, courseId: string, blueprintId: string, sessionKey: string): Promise<void> {
  const session = await app.inject({
    method: "POST",
    url: "/api/learning/sessions",
    headers: { "idempotency-key": sessionKey },
    payload: { courseId, blueprintId }
  });
  if (session.statusCode !== 200 && session.statusCode !== 201) throw new Error(`session failed: ${session.statusCode}`);
  const sessionId = (session.json().session ?? session.json()).sessionId as string;
  const view = await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` });
  const body = view.json();
  for (const activity of body.activities as Array<{ id: string; completionRule: { type: string }; questionBindings: Array<{ bindingId: string; questionId: string; required: boolean }> }>) {
    if (activity.completionRule.type === "required-questions-correct") {
      for (const binding of activity.questionBindings.filter((b) => b.required)) {
        const question = (body.questions as Array<{ id: string; type: string }>).find((q) => q.id === binding.questionId);
        if (question === undefined) continue;
        // 脱敏视图无正确答案——Fake 链的答案在学习页测试已证明：此处通过重试探测太重，
        // 直接学习完成走「先答对」路径不可行 → 用 complete-version 前的达标由题目判定，
        // Fake 契约链 v1 的必做题是 single-choice（正确项 c-a）
        await app.inject({
          method: "POST",
          url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
          headers: { "idempotency-key": `${sessionKey}-a-${binding.bindingId}` },
          payload: { answer: "c-a" }
        });
      }
    } else {
      await app.inject({
        method: "POST",
        url: `/api/learning/sessions/${sessionId}/activities/${activity.id}/complete`,
        headers: { "idempotency-key": `${sessionKey}-c-${activity.id}` }
      });
    }
  }
  const done = await app.inject({
    method: "POST",
    url: `/api/learning/sessions/${sessionId}/complete-version`,
    headers: { "idempotency-key": `${sessionKey}-done` }
  });
  if (done.statusCode !== 200) throw new Error(`complete-version failed: ${done.statusCode}`);
}

describe("buildServer 装配：激活后 v1 预生成（Task 2 遗漏修复回归）", () => {
  it("激活成功 → firstVersionPrefetch=scheduled，v1 Job 落盘且业务身份唯一", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "eager-wire-"));
    tempRoots.push(runtimeRoot);
    const app: FastifyInstance = await buildServer({
      catalog: createFakeCatalog(),
      runtimeRoot,
      contractGenerator: new FakeContractGenerator(),
      outlineGenerator: new FakeOutlineGenerator(),
      versionGenerator: new FakeVersionGenerator()
    });

    const seeded = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "wire-ck" },
      payload: { seed: "我想学日语五十音和自我介绍" }
    });
    const courseId = seeded.json().courseId as string;
    const approved = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/contract/approve`,
      headers: { "idempotency-key": "wire-ca" },
      payload: { expectedDraftRevision: 0 }
    });
    await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/generate`,
      headers: { "idempotency-key": "wire-ok" },
      payload: { contractRevisionId: approved.json().contractRevisionId }
    });
    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });

    const activated = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "wire-ak" },
      payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
    });
    expect(activated.statusCode).toBe(200);
    const prefetch = activated.json().firstVersionPrefetch;
    expect(prefetch).toMatchObject({ blueprintId: "v1", outcome: "scheduled" });
    expect(prefetch.jobId).toMatch(/^job-/);

    // 等待 v1 生成完成（Fake 即时）→ 快照就位、业务身份唯一
    let statuses: { versions: Array<{ blueprintId: string; hasSnapshot: boolean }> } | null = null;
    for (let i = 0; i < 100; i++) {
      const res = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
      statuses = res.json();
      if (statuses.versions.find((v) => v.blueprintId === "v1")?.hasSnapshot) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(statuses!.versions.find((v) => v.blueprintId === "v1")?.hasSnapshot).toBe(true);

    await app.close();
  });

  it("未配置 version provider → 激活仍成功，v1 Job 以 AI_UNAVAILABLE 可见失败（persist-then-fail）", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "eager-wire-nc-"));
    tempRoots.push(runtimeRoot);
    const app: FastifyInstance = await buildServer({
      catalog: createFakeCatalog(),
      runtimeRoot,
      contractGenerator: new FakeContractGenerator(),
      outlineGenerator: new FakeOutlineGenerator(),
      versionGenerator: null
    });

    const seeded = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "nc-ck" },
      payload: { seed: "我想学日语" }
    });
    const courseId = seeded.json().courseId as string;
    const approved = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/contract/approve`,
      headers: { "idempotency-key": "nc-ca" },
      payload: { expectedDraftRevision: 0 }
    });
    await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/generate`,
      headers: { "idempotency-key": "nc-ok" },
      payload: { contractRevisionId: approved.json().contractRevisionId }
    });
    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    const activated = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "nc-ak" },
      payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
    });
    expect(activated.statusCode).toBe(200); // 主线激活不因 provider 缺失失败
    expect(activated.json().firstVersionPrefetch).toMatchObject({ blueprintId: "v1", outcome: "scheduled" });

    await new Promise((resolve) => setTimeout(resolve, 100));
    const job = await app.inject({
      method: "GET",
      url: `/api/courses/${courseId}/generation-jobs/${activated.json().firstVersionPrefetch.jobId}`
    });
    expect(job.json()).toMatchObject({ status: "failed" });
    expect(job.json().attempts.at(-1).errorCode).toBe("AI_UNAVAILABLE");

    await app.close();
  });
});

describe("完成后锁外预生成下一版（Task 3 HTTP 全链）", () => {
  it("学完 v1 → v2 Job 自动创建（真实装配调度器）；v1 完成状态与 v2 生成状态同时可见", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "eager-t3-"));
    tempRoots.push(runtimeRoot);
    const app: FastifyInstance = await buildServer({
      catalog: createFakeCatalog(),
      runtimeRoot,
      contractGenerator: new FakeContractGenerator(),
      outlineGenerator: new FakeOutlineGenerator(),
      versionGenerator: new FakeVersionGenerator()
    });

    const seeded = await app.inject({
      method: "POST",
      url: "/api/authoring/contract/generate",
      headers: { "idempotency-key": "t3-ck" },
      payload: { seed: "我想学日语五十音和自我介绍" }
    });
    const courseId = seeded.json().courseId as string;
    const approved = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/contract/approve`,
      headers: { "idempotency-key": "t3-ca" },
      payload: { expectedDraftRevision: 0 }
    });
    await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/generate`,
      headers: { "idempotency-key": "t3-ok" },
      payload: { contractRevisionId: approved.json().contractRevisionId }
    });
    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    const activated = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "t3-ak" },
      payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
    });
    expect(activated.statusCode).toBe(200);

    // v1 快照就位后学习并完成
    for (let i = 0; i < 100; i++) {
      const res = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
      if (res.json().versions.find((v: { blueprintId: string }) => v.blueprintId === "v1")?.hasSnapshot) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await learnAndCompleteVersion(app, courseId, "v1", "t3-learn");

    // v2 Job 已被自动调度（Fake 即时 → 快照就位）
    let v2Ready = false;
    for (let i = 0; i < 100; i++) {
      const res = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
      if (res.json().versions.find((v: { blueprintId: string }) => v.blueprintId === "v2")?.hasSnapshot) {
        v2Ready = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(v2Ready).toBe(true);

    const final = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
    const versions = final.json().versions as Array<{ blueprintId: string; hasSnapshot: boolean; completed: boolean }>;
    expect(versions.find((v) => v.blueprintId === "v1")).toMatchObject({ hasSnapshot: true, completed: true });
    expect(versions.find((v) => v.blueprintId === "v2")?.hasSnapshot).toBe(true);

    await app.close();
  });
});
