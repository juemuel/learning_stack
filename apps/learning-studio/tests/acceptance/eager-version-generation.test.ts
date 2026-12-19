import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import { GenerationJobStore } from "../../src/modules/generation/job-store.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import type { FastifyInstance } from "fastify";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

type App = Awaited<ReturnType<typeof buildServer>>;
type VersionEntry = {
  blueprintId: string;
  hasSnapshot: boolean;
  completed: boolean;
  generationStatus: string;
  generationJobId?: string;
  generationErrorCode?: string;
};

/** 直接读取落盘的 Job 存储按业务身份计数（store 按 jobId 取末条记录）。 */
async function generationJobs(runtimeRoot: string, courseId: string, blueprintId: string) {
  const jobs = new GenerationJobStore(join(runtimeRoot, "authoring", "jobs.jsonl"));
  return (await jobs.listAll()).filter((job) => job.courseId === courseId && job.blueprintId === blueprintId);
}

async function readVersions(app: App, courseId: string): Promise<VersionEntry[]> {
  const res = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().versions;
}

async function readJob(app: App, courseId: string, jobId: string): Promise<{ status: string; attempts: Array<{ errorCode?: string }> }> {
  const res = await app.inject({ method: "GET", url: `/api/courses/${courseId}/generation-jobs/${jobId}` });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

/** 轮询到指定版本快照就位（Fake 即时；失败与超时都响亮报错）。 */
async function waitForSnapshot(app: App, courseId: string, blueprintId: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const entry = (await readVersions(app, courseId)).find((version) => version.blueprintId === blueprintId);
    if (entry?.hasSnapshot) return;
    if (entry?.generationStatus === "failed" || entry?.generationStatus === "recovery-required") {
      throw new Error(`${courseId} ${blueprintId} generation ${entry.generationStatus}: ${entry.generationErrorCode}`);
    }
    if (Date.now() > deadline) throw new Error(`snapshot not ready: ${courseId} ${blueprintId} (${entry?.generationStatus ?? "missing"})`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function waitForJobTerminal(app: App, courseId: string, jobId: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const job = await readJob(app, courseId, jobId);
    if (["succeeded", "failed", "recovery-required"].includes(job.status)) return job;
    if (Date.now() > deadline) throw new Error(`job not terminal: ${jobId} (${job.status})`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** 经 HTTP 走 seed → Contract 审批 → 大纲生成 → 激活（真实装配）。 */
async function activateCourse(app: App, keyPrefix: string): Promise<{ courseId: string; response: Record<string, any> }> {
  const seeded = await app.inject({
    method: "POST",
    url: "/api/authoring/contract/generate",
    headers: { "idempotency-key": `${keyPrefix}-ck` },
    payload: { seed: "我想学日语五十音和自我介绍" }
  });
  const courseId = seeded.json().courseId as string;
  const approved = await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/contract/approve`,
    headers: { "idempotency-key": `${keyPrefix}-ca` },
    payload: { expectedDraftRevision: 0 }
  });
  const generated = await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/generate`,
    headers: { "idempotency-key": `${keyPrefix}-ok` },
    payload: { contractRevisionId: approved.json().contractRevisionId }
  });
  expect(generated.statusCode, generated.body).toBe(201);
  const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
  const activated = await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/activate`,
    headers: { "idempotency-key": `${keyPrefix}-ak` },
    payload: {
      expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId,
      expectedDraftRevision: 0
    }
  });
  expect(activated.statusCode, activated.body).toBe(200);
  return { courseId, response: activated.json() };
}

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
      if (statuses!.versions.find((v) => v.blueprintId === "v1")?.hasSnapshot) break;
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
    // 激活即创建 v1 Job，且业务身份唯一（门禁 2）
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(1);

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
    // 学习不触发生成、完成后调度一次：v1 与 v2 各自恰好一个 Job
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(1);
    expect(await generationJobs(runtimeRoot, courseId, "v2")).toHaveLength(1);

    await app.close();
  });
});

describe("启动补偿扫描（Task 5：存量课程，design §6）", () => {
  /** 预生成调度器接线之前的装配：SyllabusService 没有 versionPrefetch，激活不会调度 v1。 */
  function legacySyllabusService(runtimeRoot: string): SyllabusService {
    const store = new SyllabusStore(join(runtimeRoot, "syllabus"), join(runtimeRoot, "versions"));
    return new SyllabusService({
      store,
      contractStore: new ContractStore(store.syllabusRoot),
      contractGenerator: new FakeContractGenerator(),
      generator: new FakeOutlineGenerator(),
      events: new EventLog(join(runtimeRoot, "authoring", "events.jsonl")),
      lock: new CourseLock(),
      quarantineRoot: join(runtimeRoot, "quarantine")
    });
  }

  /** 复现存量状态：激活成功、首版本无快照、无 Job。 */
  async function activateWithoutPrefetch(runtimeRoot: string, keyPrefix: string): Promise<string> {
    const syllabus = legacySyllabusService(runtimeRoot);
    const seeded = await syllabus.generateContract({ seed: "我想学日语五十音和自我介绍" }, `${keyPrefix}-ck`);
    const approved = await syllabus.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, `${keyPrefix}-ca`);
    await syllabus.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, `${keyPrefix}-ok`);
    const activated = await syllabus.activate(
      seeded.courseId,
      { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 },
      `${keyPrefix}-ak`
    );
    expect(activated.firstVersionPrefetch ?? null).toBeNull(); // 未装配调度器：激活时没有预生成
    return seeded.courseId;
  }

  const fakeAssembly = (runtimeRoot: string, versionGenerator: FakeVersionGenerator | null = new FakeVersionGenerator()) => ({
    catalog: createFakeCatalog(),
    runtimeRoot,
    contractGenerator: new FakeContractGenerator(),
    outlineGenerator: new FakeOutlineGenerator(),
    versionGenerator
  });

  it("存量课程冷启动：尚未发起任何生成请求，v1 Job 已补建且快照就位；再次冷启动不覆盖、不重复、不提前生成 v2", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "eager-legacy-"));
    tempRoots.push(runtimeRoot);
    const courseId = await activateWithoutPrefetch(runtimeRoot, "legacy");
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(0);

    const app = await buildServer(fakeAssembly(runtimeRoot));
    // buildServer 返回时启动扫描已完成：Job 已落盘
    const jobs = await generationJobs(runtimeRoot, courseId, "v1");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ blueprintId: "v1", status: expect.stringMatching(/queued|running|succeeded/) });
    await waitForSnapshot(app, courseId, "v1");
    expect((await readVersions(app, courseId)).find((v) => v.blueprintId === "v1")).toMatchObject({
      hasSnapshot: true,
      generationStatus: "succeeded"
    });
    // 只补首版本：v2 仍等 v1 完成后调度
    expect((await readVersions(app, courseId)).find((v) => v.blueprintId === "v2")).toMatchObject({
      hasSnapshot: false,
      generationStatus: "not-started"
    });
    await app.close();

    const again = await buildServer(fakeAssembly(runtimeRoot));
    expect((await readVersions(again, courseId)).find((v) => v.blueprintId === "v1")).toMatchObject({
      hasSnapshot: true,
      generationStatus: "succeeded"
    });
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(1);
    expect(await generationJobs(runtimeRoot, courseId, "v2")).toHaveLength(0);
    await again.close();
  });

  it("存量课程的 v1 Job 已失败：课程仍可见，再次冷启动不自动重试；配置 provider 后从课程级入口重试原 Job 成功", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "eager-legacy-failed-"));
    tempRoots.push(runtimeRoot);
    const courseId = await activateWithoutPrefetch(runtimeRoot, "legacy-failed");
    const unconfigured = () => fakeAssembly(runtimeRoot, null);

    // 首次启动未配置 provider：补偿 Job 落盘后以 AI_UNAVAILABLE 可见失败（persist-then-fail）
    const first = await buildServer(unconfigured());
    const [job] = await generationJobs(runtimeRoot, courseId, "v1");
    expect(job).toBeDefined();
    const failed = await waitForJobTerminal(first, courseId, job!.jobId);
    expect(failed.status).toBe("failed");
    expect(failed.attempts.at(-1)?.errorCode).toBe("AI_UNAVAILABLE");
    // 失败不撤销激活：课程与版本照常可见，并携带失败 Job 与原因
    expect((await readVersions(first, courseId)).find((v) => v.blueprintId === "v1")).toMatchObject({
      hasSnapshot: false,
      generationStatus: "failed",
      generationJobId: job!.jobId,
      generationErrorCode: "AI_UNAVAILABLE"
    });
    await first.close();

    // 再次冷启动：失败 Job 只保留状态，不自动重试
    const restarted = await buildServer(unconfigured());
    const kept = (await generationJobs(runtimeRoot, courseId, "v1"))[0]!;
    expect(kept.jobId).toBe(job!.jobId);
    expect(kept.attempts).toHaveLength(failed.attempts.length);
    await restarted.close();

    // provider 就位后：仍不自动重试，由课程级入口显式重试原 Job（attemptNo+1，不重建业务身份）
    const recovered = await buildServer(fakeAssembly(runtimeRoot));
    expect((await generationJobs(runtimeRoot, courseId, "v1"))[0]!.attempts).toHaveLength(failed.attempts.length);
    const retry = await recovered.inject({
      method: "POST",
      url: `/api/courses/${courseId}/generation-jobs/${job!.jobId}/retry`,
      headers: { "idempotency-key": "legacy-failed-retry" }
    });
    expect(retry.statusCode, retry.body).toBe(200);
    await waitForSnapshot(recovered, courseId, "v1");
    const jobs = await generationJobs(runtimeRoot, courseId, "v1");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.attempts).toHaveLength(failed.attempts.length + 1);
    await recovered.close();
  });

  it("已激活课程的大纲包读不回来：扫描记日志、不建 Job、不阻塞启动，其他存量课程照常补偿", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "eager-legacy-unreadable-"));
    tempRoots.push(runtimeRoot);
    const courseId = await activateWithoutPrefetch(runtimeRoot, "unreadable-ok");
    const broken = await activateWithoutPrefetch(runtimeRoot, "unreadable-broken");
    const pointer = JSON.parse(
      await readFile(join(runtimeRoot, "syllabus", broken, "current.json"), "utf8")
    ) as { revisionNumber: number };
    await writeFile(join(runtimeRoot, "syllabus", broken, `rev-${pointer.revisionNumber}`, "content.json"), "");

    // 日志回调经 app.log 接入：走失败路径也不得让启动失败
    const app = await buildServer(fakeAssembly(runtimeRoot));
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(1);
    await waitForSnapshot(app, courseId, "v1");
    expect(await generationJobs(runtimeRoot, broken, "v1")).toHaveLength(0);
    // 该课自身无法提供学习（大纲包不可读 → 404），但不影响启动与其他课程
    const unservable = await app.inject({ method: "GET", url: `/api/courses/${broken}/versions` });
    expect(unservable.statusCode).toBe(404);
    await app.close();
  });
});

describe("总览页手动「开始生成」自救入口与业务身份唯一（审批条件 4；门禁 2、6）", () => {
  it("激活即唯一的 v1 Job；读取版本列表与进入学习不新增生成；未开始的 v2 手动开始生成幂等，完成后调度复用同一快照", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "eager-manual-"));
    tempRoots.push(runtimeRoot);
    const app: FastifyInstance = await buildServer({
      catalog: createFakeCatalog(),
      runtimeRoot,
      contractGenerator: new FakeContractGenerator(),
      outlineGenerator: new FakeOutlineGenerator(),
      versionGenerator: new FakeVersionGenerator()
    });
    const { courseId, response } = await activateCourse(app, "manual");
    expect(response.firstVersionPrefetch).toMatchObject({ blueprintId: "v1", outcome: "scheduled" });
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(1);
    await waitForSnapshot(app, courseId, "v1");

    // 学习页路径：读取版本列表、建会话、读会话视图都不产生 generation 请求
    const session = await app.inject({
      method: "POST",
      url: "/api/learning/sessions",
      headers: { "idempotency-key": "manual-sess" },
      payload: { courseId, blueprintId: "v1" }
    });
    expect(session.statusCode, session.body).toBe(201);
    const sessionId = (session.json().session ?? session.json()).sessionId as string;
    expect((await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` })).statusCode).toBe(200);
    await readVersions(app, courseId);
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(1);
    expect((await readVersions(app, courseId)).find((v) => v.blueprintId === "v2")).toMatchObject({
      hasSnapshot: false,
      generationStatus: "not-started"
    });
    expect(await generationJobs(runtimeRoot, courseId, "v2")).toHaveLength(0);

    // 手动「开始生成」（运行期调度在建 Job 前崩溃时的自救入口）：首次点击创建 Job
    const startUrl = `/api/courses/${courseId}/versions/v2/generation`;
    const started = await app.inject({ method: "POST", url: startUrl, headers: { "idempotency-key": "manual-v2-a" } });
    expect(started.statusCode, started.body).toBe(202);
    await waitForSnapshot(app, courseId, "v2");
    // 再点（新的幂等键）：命中同身份 Job / 已留存快照，不建第二个 Job
    const again = await app.inject({ method: "POST", url: startUrl, headers: { "idempotency-key": "manual-v2-b" } });
    expect([200, 202]).toContain(again.statusCode);
    expect(await generationJobs(runtimeRoot, courseId, "v2")).toHaveLength(1);

    // 学完 v1 → 完成后调度命中 v2 既有快照，两个版本的业务身份仍各自唯一
    await learnAndCompleteVersion(app, courseId, "v1", "manual-learn");
    expect(await generationJobs(runtimeRoot, courseId, "v1")).toHaveLength(1);
    expect(await generationJobs(runtimeRoot, courseId, "v2")).toHaveLength(1);
    const final = await readVersions(app, courseId);
    expect(final.find((v) => v.blueprintId === "v1")).toMatchObject({ hasSnapshot: true, completed: true });
    expect(final.find((v) => v.blueprintId === "v2")).toMatchObject({ hasSnapshot: true, generationStatus: "succeeded" });

    await app.close();
  });
});
