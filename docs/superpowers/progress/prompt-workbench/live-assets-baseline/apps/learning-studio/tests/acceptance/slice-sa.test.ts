import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];

/** Windows 清理重试：激活预生成的异步 attempt 可能仍持有句柄（ENOTEMPTY/EBUSY）。 */
async function rmWithRetry(root: string, attempts = 6): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      return;
    } catch (error) {
      if (attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150 * attempt));
    }
  }
}

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rmWithRetry(root)));
});

async function makeTempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

/** 真实接线：空 data 目录的 FileCourseCatalog（acceptance 不碰旧课程）+ 独立 runtimeRoot；Fake 经 outlineGenerator 显式注入（测试的显式开发模式）。 */
async function makeApp() {
  const dataRoot = await makeTempDir("learning-studio-sa-data-");
  const runtimeRoot = await makeTempDir("learning-studio-sa-runtime-");
  const app = await buildServer({
    catalog: new FileCourseCatalog(dataRoot),
    runtimeRoot,
    outlineGenerator: new FakeOutlineGenerator(),
    contractGenerator: new FakeContractGenerator(),
    // 2026-09-24 预生成：激活即调度 v1，测试必须用确定性 Fake（否则环境里的真实
    // provider 会在激活后被预生成调度外呼，测试超时/目录清理竞态 ENOTEMPTY）
    versionGenerator: new FakeVersionGenerator()
  });
  return { app, dataRoot, runtimeRoot };
}

async function generate(
  app: Awaited<ReturnType<typeof makeApp>>["app"],
  key: string,
  userBrief = "我想学日语五十音和自我介绍"
) {
  return app.inject({
    method: "POST",
    url: "/api/authoring/syllabus/generate",
    headers: { "idempotency-key": key },
    payload: { userBrief }
  });
}

/** 与 syllabus-service 的 hashRequest 同构：sha256(JSON.stringify({ courseId, body }))；body 键序必须与服务端一致。 */
function activateRequestHash(courseId: string, body: unknown): string {
  return createHash("sha256").update(JSON.stringify({ courseId, body })).digest("hex");
}

describe("S-A end-to-end acceptance", () => {
  it("全主链：生成→审阅→微调（带 key）→激活→磁盘布局 + completed 事件", async () => {
    const { app, runtimeRoot } = await makeApp();
    const BRIEF = "我想学日语五十音和自我介绍";

    // 1) generate：201；courseId 由 key 确定性派生（c + 16 hex，S-1 ids.ts）
    const gen = await generate(app, "g1", BRIEF);
    expect(gen.statusCode).toBe(201);
    const created = gen.json();
    expect(created.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(created.draft.draftRevision).toBe(0);
    expect(created.draft.userBrief).toBe(BRIEF);
    const courseId = created.courseId as string;
    const courseDir = join(runtimeRoot, "syllabus", courseId);

    // 2) overview：draft 在、current 空、未锁定、乐观令牌 null（品牌新课程）
    const overview0 = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview0.statusCode).toBe(200);
    expect(overview0.json()).toMatchObject({
      courseId,
      kind: "new",
      locked: false,
      hasSnapshots: false,
      expectedCurrentSyllabusRevisionId: null,
      current: null
    });
    expect(overview0.json().draft.draftRevision).toBe(0);

    // 3) 幂等：同 key 同 brief 重放返回既有结果；同 key 异 brief → 409 IDEMPOTENCY_KEY_REUSED
    const replay = await generate(app, "g1", BRIEF);
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(created);
    const mismatched = await generate(app, "g1", "我想学英语");
    expect(mismatched.statusCode).toBe(409);
    expect(mismatched.json().code).toBe("IDEMPOTENCY_KEY_REUSED");

    // 4) NL 微调（PUT 必带 key，spec §14.3）：expectedDraftRevision 0 → draftRevision 1、反馈并入
    const tuned = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      headers: { "idempotency-key": "t1" },
      payload: { feedback: "请多安排口语练习与复习环节", expectedDraftRevision: 0 }
    });
    expect(tuned.statusCode).toBe(200);
    expect(tuned.json().draft.draftRevision).toBe(1);
    expect(tuned.json().draft.description).toContain("请多安排口语练习与复习环节");

    // 同 key 同 body 重放（响应丢失重试）→ 200 且不重复并入
    const tuneReplay = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      headers: { "idempotency-key": "t1" },
      payload: { feedback: "请多安排口语练习与复习环节", expectedDraftRevision: 0 }
    });
    expect(tuneReplay.statusCode).toBe(200);
    expect(tuneReplay.json().draft.draftRevision).toBe(1);

    // 过期 draft 令牌再微调 → 409 DRAFT_STALE
    const staleTune = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      headers: { "idempotency-key": "t2" },
      payload: { feedback: "再来一轮", expectedDraftRevision: 0 }
    });
    expect(staleTune.statusCode).toBe(409);
    expect(staleTune.json().code).toBe("DRAFT_STALE");

    // 5) 激活：draft 删除、current 生效（rev 1）；返回 overview 的 current 带稳定 syl id
    const act = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a1" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 1 }
    });
    expect(act.statusCode).toBe(200);
    const activated = act.json().overview;
    expect(activated.draft).toBeNull();
    expect(activated.current.revisionNumber).toBe(1);
    expect(activated.current.baseSyllabusRevisionId).toBeNull();
    expect(activated.current.syllabusRevisionId).toMatch(/^syl-[0-9a-f]{16}$/);
    const sylId = activated.current.syllabusRevisionId as string;
    expect(activated.expectedCurrentSyllabusRevisionId).toBe(sylId);

    // 6) 同 key 激活幂等重放 → 200、返回**原激活结果**（rev-1，v2 评审修复）、不新增 rev 包
    const actReplay = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a1" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 1 }
    });
    expect(actReplay.statusCode).toBe(200);
    expect(actReplay.json().overview.current.revisionNumber).toBe(1);
    expect(actReplay.json().overview.current.syllabusRevisionId).toBe(sylId);

    // 7) 过期乐观令牌再激活（新 key、旧令牌 null）→ 409 SYLLABUS_CHANGED
    const staleAct = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a2" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 1 }
    });
    expect(staleAct.statusCode).toBe(409);
    expect(staleAct.json().code).toBe("SYLLABUS_LOCKED"); // 2026-09-24 冻结：激活后再激活统一拒绝

    // 8) 磁盘布局（S-2）：激活即弃 draft；course/current/rev-1 就位；无 .activating-* 残留
    await expect(readFile(join(courseDir, "draft.json"))).rejects.toThrow();
    const courseJson = JSON.parse(await readFile(join(courseDir, "course.json"), "utf8")) as {
      courseId: string;
      kind: string;
      currentSyllabusRevisionId: string;
    };
    expect(courseJson).toMatchObject({ courseId, kind: "new", currentSyllabusRevisionId: sylId });
    const pointer = JSON.parse(await readFile(join(courseDir, "current.json"), "utf8")) as {
      syllabusRevisionId: string;
      revisionNumber: number;
      activation: { key: string };
    };
    expect(pointer).toMatchObject({ syllabusRevisionId: sylId, revisionNumber: 1 });
    expect(pointer.activation.key).toBe("a1");
    const entries = await readdir(courseDir);
    expect(entries.filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    expect(entries.filter((name) => name.startsWith(".activating-"))).toEqual([]);
    const manifest = JSON.parse(await readFile(join(courseDir, "rev-1", "manifest.json"), "utf8")) as {
      revisionId: string;
      syllabusRevisionId: string;
      revisionNumber: number;
      courseId: string;
      courseTitle: string;
      baseSyllabusRevisionId: string | null;
      contentSha256: string;
    };
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      revisionId: "rev-1",
      syllabusRevisionId: sylId,
      revisionNumber: 1,
      courseId,
      baseSyllabusRevisionId: null
    });
    expect(manifest.courseTitle).toBeTruthy();
    expect(manifest.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    const content = JSON.parse(await readFile(join(courseDir, "rev-1", "content.json"), "utf8")) as {
      userBrief: string;
      versionBlueprints: unknown[];
    };
    expect(content.userBrief).toBe(BRIEF);
    expect(content.versionBlueprints.length).toBeGreaterThan(0);

    // 9) 制作库行：draft → activated
    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.statusCode).toBe(200);
    expect(lib.json().courses).toHaveLength(1);
    expect(lib.json().courses[0]).toMatchObject({ courseId, state: "activated", draftRevision: null });

    // 10) 事件落盘：shared EventLog（authoring/events.jsonl）含 completed syllabus-activate
    const events = await readFile(join(runtimeRoot, "authoring", "events.jsonl"), "utf8");
    expect(events).toContain('"action":"syllabus-activate"');
    expect(events).toContain('"phase":"completed"');
    expect(events).toContain(courseId);

    await app.close();
  });

  it("重启持久性：同 runtimeRoot 冷启动后 current 仍在、无再生、无 rev-2", async () => {
    const { app, dataRoot, runtimeRoot } = await makeApp();
    const BRIEF = "我想学指数基金定投入门";
    const gen = await generate(app, "g1", BRIEF);
    const courseId = gen.json().courseId as string;
    const courseDir = join(runtimeRoot, "syllabus", courseId);

    const act = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a1" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }
    });
    expect(act.statusCode).toBe(200);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    await app.close();

    // 冷启动：同一 runtimeRoot 重建（Fake 显式注入）；两个 startupRecovery 对账 no-op，不得重放/再生
    const restarted = await buildServer({
      catalog: new FileCourseCatalog(dataRoot),
      runtimeRoot,
      outlineGenerator: new FakeOutlineGenerator()
    });
    const overview = await restarted.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().draft).toBeNull();
    expect(overview.json().current.revisionNumber).toBe(1);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    const lib = await restarted.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.json().courses).toHaveLength(1);
    expect(lib.json().courses[0]).toMatchObject({ courseId, state: "activated" });
    await restarted.close();
  });

  it("崩溃窗口冷启动恢复（v2）：started + rev 包 + 指针已就位、completed 缺失 → recovery 补 completed 并收尾；同 key 重放不产生 rev-2", async () => {
    const { app, dataRoot, runtimeRoot } = await makeApp();
    const gen = await generate(app, "cw-gen", "我想学日语五十音");
    const courseId = gen.json().courseId as string;
    const courseDir = join(runtimeRoot, "syllabus", courseId);
    await app.close();

    // 在真实 runtimeRoot 上手工构造崩溃残局（窗口 A）：draft 仍在；started 事件已写；
    // rev-1 包与 current 指针已提交（durable mutation 完成）；completed 未写、course.current 未更。
    const store = new SyllabusStore(join(runtimeRoot, "syllabus"), join(runtimeRoot, "versions"));
    const events = new EventLog(join(runtimeRoot, "authoring", "events.jsonl"));
    const draft = await store.readDraft(courseId);
    expect(draft).not.toBeNull();
    const body = { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 };
    const requestHash = activateRequestHash(courseId, body); // 与服务端 hashRequest({courseId, body}) 同构
    const target = `syl-${"ab".repeat(8)}`;
    const started = await events.appendStarted({
      key: "cw-act",
      courseId,
      action: "syllabus-activate",
      requestHash,
      targetSyllabusRevisionId: target
    });
    const identity = { eventId: started.id, key: "cw-act", requestHash, targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(
      courseId,
      "rev-1",
      {
        description: draft!.description,
        userBrief: draft!.userBrief,
        teachingNorms: draft!.teachingNorms,
        versionBlueprints: draft!.versionBlueprints
      },
      identity,
      null,
      draft!.title
    );
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });

    // 冷启动：同 runtimeRoot 重建 → startupRecovery 三元对账通过 → 补 completed 并收尾（更新 course、删 draft）
    const restarted = await buildServer({
      catalog: new FileCourseCatalog(dataRoot),
      runtimeRoot,
      outlineGenerator: new FakeOutlineGenerator()
    });
    const overview = await restarted.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().draft).toBeNull();
    expect(overview.json().current).toMatchObject({ syllabusRevisionId: target, revisionNumber: 1 });
    expect(overview.json().expectedCurrentSyllabusRevisionId).toBe(target);

    const eventLines = (await readFile(join(runtimeRoot, "authoring", "events.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { key: string; phase: string });
    const terminals = eventLines.filter((event) => event.key === "cw-act" && event.phase !== "started");
    expect(terminals).toHaveLength(1);
    expect(terminals[0].phase).toBe("completed");

    const courseJson = JSON.parse(await readFile(join(courseDir, "course.json"), "utf8")) as { currentSyllabusRevisionId: string | null };
    expect(courseJson.currentSyllabusRevisionId).toBe(target);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    expect((await readdir(courseDir)).filter((name) => name.startsWith(".activating-"))).toEqual([]);

    // 同 key 同 body 重放（HTTP）：返回原激活结果，不产生 rev-2
    const replay = await restarted.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "cw-act" },
      payload: body
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().overview.current.syllabusRevisionId).toBe(target);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    await restarted.close();
  });
});
