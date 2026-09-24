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
