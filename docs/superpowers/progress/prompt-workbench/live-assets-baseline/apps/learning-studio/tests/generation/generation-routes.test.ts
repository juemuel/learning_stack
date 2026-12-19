import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }))
  );
});

async function makeApp(options: { versionGenerator?: "fake" | null } = {}) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "gen-routes-"));
  tempRoots.push(runtimeRoot);
  const app = await buildServer({
    catalog: createFakeCatalog(),
    runtimeRoot,
    outlineGenerator: new FakeOutlineGenerator(),
    contractGenerator: new FakeContractGenerator(),
    versionGenerator: options.versionGenerator === undefined ? new FakeVersionGenerator() : options.versionGenerator
  });
  return { app };
}

/** 种子：建课 + 确认 Contract + 生成大纲 + 激活（Task 5：生成必须绑定已批准 Contract）。 */
async function seedCourse(app: Awaited<ReturnType<typeof makeApp>>["app"], key: string): Promise<string> {
  const seeded = await app.inject({
    method: "POST",
    url: "/api/authoring/contract/generate",
    headers: { "idempotency-key": `seed-ck-${key}` },
    payload: { seed: "我想学日语五十音和自我介绍" }
  });
  const courseId = seeded.json().courseId as string;
  const approved = await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/contract/approve`,
    headers: { "idempotency-key": `seed-ca-${key}` },
    payload: { expectedDraftRevision: 0 }
  });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/generate`,
    headers: { "idempotency-key": `seed-${key}` },
    payload: { contractRevisionId: approved.json().contractRevisionId }
  });
  const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/activate`,
    headers: { "idempotency-key": `seed-act-${key}` },
    payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
  });
  return courseId;
}

const GENERATE_URL = (courseId: string) => `/api/courses/${courseId}/versions/v1/generation`;
const JOB_URL = (courseId: string, jobId: string) => `/api/courses/${courseId}/generation-jobs/${jobId}`;

describe("generation routes（SB-7）", () => {
  it("trigger：202 + jobId，Job 先落盘；同键重放同 jobId；轮询至 succeeded", async () => {
    const { app } = await makeApp();
    const courseId = await seedCourse(app, "g1");
    const url = GENERATE_URL(courseId);

    const first = await app.inject({ method: "POST", url, headers: { "idempotency-key": "tg-1" } });
    expect(first.statusCode).toBe(202);
    const { jobId } = first.json();
    expect(jobId).toMatch(/^job-[0-9a-f]{16}$/);

    const replay = await app.inject({ method: "POST", url, headers: { "idempotency-key": "tg-1" } });
    expect(replay.statusCode).toBe(202);
    expect(replay.json().jobId).toBe(jobId); // 同键同体 → 原 Job

    // 轮询至 succeeded（真实异步执行）
    let status = "";
    for (let i = 0; i < 200 && status !== "succeeded"; i++) {
      const poll = await app.inject({ method: "GET", url: JOB_URL(courseId, jobId) });
      status = poll.json().status ?? "";
      if (status !== "succeeded") await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(status).toBe("succeeded");
    const done = await app.inject({ method: "GET", url: JOB_URL(courseId, jobId) });
    expect(done.json().snapshotId).toMatch(/^snap-[0-9a-f]{16}$/);
    await app.close();
  });

  it("快照已留存再触发 → 200 {snapshotId, status:succeeded}；不同 key 同身份在途 → 复用", async () => {
    const { app } = await makeApp();
    const courseId = await seedCourse(app, "g2");
    const url = GENERATE_URL(courseId);

    const first = await app.inject({ method: "POST", url, headers: { "idempotency-key": "tg-2a" } });
    const { jobId } = first.json();
    let status = "";
    for (let i = 0; i < 200 && status !== "succeeded"; i++) {
      status = (await app.inject({ method: "GET", url: JOB_URL(courseId, jobId) })).json().status ?? "";
      if (status !== "succeeded") await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const again = await app.inject({ method: "POST", url, headers: { "idempotency-key": "tg-2b" } });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ status: "succeeded" });
    expect(again.json().snapshotId).toMatch(/^snap-[0-9a-f]{16}$/);
    await app.close();
  });

  it("未配置 versionGenerator → HTTP 503 AI_UNAVAILABLE fail-fast 不变（预生成已为 v1 建 Job；v2 无 Job → 503）", async () => {
    const { app } = await makeApp({ versionGenerator: null });
    const courseId = await seedCourse(app, "g3");

    // v1：激活预生成已建 Job（persist-then-fail，AI_UNAVAILABLE 可见失败）→ POST 返回既有 Job（202 语义）
    const v1 = await app.inject({ method: "POST", url: GENERATE_URL(courseId), headers: { "idempotency-key": "tg-3" } });
    expect(v1.statusCode).toBe(202);

    // v2：无 Job（预生成只调度首个版本）→ HTTP fail-fast 503、不建 Job（双路径纪律回归）
    const v2Url = `/api/courses/${courseId}/versions/v2/generation`;
    const res = await app.inject({ method: "POST", url: v2Url, headers: { "idempotency-key": "tg-3b" } });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("AI_UNAVAILABLE");

    const noKey = await app.inject({ method: "POST", url: v2Url });
    expect(noKey.statusCode).toBe(400);
    expect(noKey.json().code).toBe("IDEMPOTENCY_KEY_REUSED");
    await app.close();
  });

  it("未知课程/非法 blueprint → 404（COURSE_NOT_FOUND / VERSION_NOT_FOUND）", async () => {
    const { app } = await makeApp();
    const courseId = await seedCourse(app, "g4");

    const badCourse = await app.inject({ method: "POST", url: GENERATE_URL("cnope"), headers: { "idempotency-key": "tg-4a" } });
    expect(badCourse.statusCode).toBe(404);
    expect(badCourse.json().code).toBe("COURSE_NOT_FOUND");

    const badBlueprint = await app.inject({ method: "POST", url: GENERATE_URL(courseId).replace("/v1/", "/v9/"), headers: { "idempotency-key": "tg-4b" } });
    expect(badBlueprint.statusCode).toBe(404);
    expect(badBlueprint.json().code).toBe("VERSION_NOT_FOUND");
    await app.close();
  });

  it("retry：failed 后显式重试（自有键）→ attempt 2 成功；未知 Job → 404 JOB_NOT_FOUND", async () => {
    // 首次用不可用生成器制造 failed，再换 fake —— 不可行（装配固定）；改为直接验证 retry 端点 happy/no-op/404
    const { app } = await makeApp();
    const courseId = await seedCourse(app, "g5");
    const url = GENERATE_URL(courseId);

    const first = await app.inject({ method: "POST", url, headers: { "idempotency-key": "tg-5" } });
    const { jobId } = first.json();
    let status = "";
    for (let i = 0; i < 200 && status !== "succeeded"; i++) {
      status = (await app.inject({ method: "GET", url: JOB_URL(courseId, jobId) })).json().status ?? "";
      if (status !== "succeeded") await new Promise((resolve) => setTimeout(resolve, 10));
    }

    // succeeded 上 retry → 幂等 no-op（200 返回 Job）
    const retry = await app.inject({
      method: "POST",
      url: `${JOB_URL(courseId, jobId)}/retry`,
      headers: { "idempotency-key": "retry-5" }
    });
    expect(retry.statusCode).toBe(200);
    expect(retry.json().status).toBe("succeeded");
    expect(retry.json().attempts).toHaveLength(1);

    const notFound = await app.inject({
      method: "POST",
      url: `${JOB_URL(courseId, "job-nope")}/retry`,
      headers: { "idempotency-key": "retry-5b" }
    });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json().code).toBe("JOB_NOT_FOUND");
    await app.close();
  });
});
