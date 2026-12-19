import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { loadDotEnvFile } from "../../src/server/config.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import { createAnswerJudgeFromEnv } from "../../src/modules/learning/answer-judge.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";

/**
 * MVP 收口（2026-09-15）：真实 AI provider 主链验收。
 *
 * 与 Fake 验收（tests/acceptance/slice-sb.test.ts）的区别：本文件走环境装配的
 * HttpAIGateway（LEARNING_STUDIO_AI_*，含 apps/learning-studio/.env），真实外呼，
 * 验证六件事：
 *   1. Contract 阶段失败 → 503 AI_UNAVAILABLE，零持久化；成功时先 Contract 后大纲。
 *   2. 用户参考资料贯穿激活（rev-N content.json 保留 references）与 Version
 *      生成（快照内容包含参考资料中的标志性方法名）。
 *   3. 同一 runtime 内先后生成 JLPT 课程与非语言课程，后者不被
 *      JLPT/CFA/Python 模板污染（无假名/语法卡/代码块/相关术语）。
 *   4. Version 生成失败（真实 endpoint 返回失败）不产生任何快照目录；
 *      retry（自有幂等键）后成功落盘。
 *   5. 生成 → 学习 → 断点恢复（lastActivityId + 部分进度）→ 完成解锁 v2；
 *      存量课程的复习入口如实为空。
 *   6.（2026-09-24 Eager 时序 + 2026-09-22 Activity 教学页收口）正式建课路径上：
 *      激活即建 v1 Job；provider 失败时 Job 可见、可从课程级入口重试；学习页不新增
 *      generation；完成即建 v2 Job 并派生复习项；v1 真实产物中的锚点题 / AI 增强判定 / 降级。
 *
 * 默认跳过；显式开启：
 *   LEARNING_STUDIO_REAL_AI=1 pnpm vitest run tests/manual/real-provider-mainchain.test.ts
 *
 * **彩排（零费用）**：同一份脚本换上假生成器与临时运行时，只验证脚本自身——建课路径、续跑
 * 判定、断言字段。每次付费运行前先彩排；彩排通过**不是**真实 provider 验收，结论不得引用：
 *   LEARNING_STUDIO_REAL_AI=rehearsal pnpm vitest run tests/manual/real-provider-mainchain.test.ts
 *
 * **断点续跑设计**：runtime 使用仓库内稳定目录 `.real-acceptance-runtime/`
 * （已 gitignore）。所有写入端点幂等（同键同体重放免 AI 费用、generation
 * 快照留存直接 200、session 同键返回未结束会话），失败修复后重跑从断点继续，
 * 不重复支付已完成的 AI 调用。各用例对「已存在状态」显式判定。
 *
 * **存量夹具（用例 1–5）**：咖啡 / JLPT 两门课是 2026-09-15 经 userBrief shim
 * （`POST /api/authoring/syllabus/generate`）创建的。shim 只产出「provisional 大纲 + 未批准
 * Contract Draft」，其课程按设计不能生成版本（`CONTRACT_NOT_APPROVED`，且不可重试；产品的
 * 建课页面只走 Contract 正式路径）。因此这五条只验证大纲生成与存量快照上的学习 / 复习行为，
 * 夹具不在运行时（空目录首跑）时整体跳过——从零建课的全链以用例 6 为准。
 */

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RUN_REAL = process.env.LEARNING_STUDIO_REAL_AI === "1";
/** 彩排模式：假生成器 + 临时运行时，零费用地验证脚本自身；不是真实 provider 验收。 */
const REHEARSAL = process.env.LEARNING_STUDIO_REAL_AI === "rehearsal";
/** 彩排用固定运行时（可选）：对同一目录复跑，验证续跑判定不重复付费；须自行清理。 */
const REHEARSAL_ROOT = process.env.LEARNING_STUDIO_REHEARSAL_ROOT;
const STABLE_RUNTIME = REHEARSAL
  ? (REHEARSAL_ROOT ?? (await mkdtemp(join(tmpdir(), "learning-studio-rehearsal-"))))
  : join(appRoot, ".real-acceptance-runtime");
/** retry 是「新 attempt 而非重放」：同键重放不会执行，故每次运行用新 retry 键。 */
const RUN_STAMP = Date.now().toString(36);

if (RUN_REAL) {
  // 显式进程环境优先于 .env；先放宽超时再加载，避免 .env 覆盖。
  process.env.LEARNING_STUDIO_AI_TIMEOUT_MS ||= "300000";
  loadDotEnvFile(join(appRoot, ".env"));
}

const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/; // 平假名 + 片假名
const POLLUTION_TERMS = [/JLPT/i, /CFA/, /N5/, /python/i];

/** 课程 B（非语言/非代码/非金融领域）用的标志性方法名，用于 grounding 贯穿断言。 */
const GROUNDING_TOKEN = "青石三问";

const tempDataRoots: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempDataRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }))
  );
});
afterAll(async () => {
  if (REHEARSAL && REHEARSAL_ROOT === undefined) {
    await rm(STABLE_RUNTIME, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

type App = Awaited<ReturnType<typeof buildServer>>;

/** 环境装配（真实 provider）的服务实例；failEndpoint = 同 host 不存在路径（真实 404）。 */
async function makeRealApp(options: { failEndpoint?: boolean } = {}): Promise<App> {
  if (REHEARSAL) {
    // 「provider 失效」= 对应生成器缺席（与真实 404 同样落为 AI_UNAVAILABLE）
    return buildServer({
      catalog: createFakeCatalog(),
      runtimeRoot: STABLE_RUNTIME,
      contractGenerator: options.failEndpoint ? null : new FakeContractGenerator(),
      outlineGenerator: options.failEndpoint ? null : new FakeOutlineGenerator(),
      versionGenerator: options.failEndpoint ? null : new FakeVersionGenerator()
    });
  }
  // 强制覆盖（不用 ||=）：整版生成对该 provider 常超 2 分钟，任何 120s 级别残留值都会
  // 造成伪超时；在 buildServer 读 env 前钉死。
  process.env.LEARNING_STUDIO_AI_TIMEOUT_MS = "600000";
  const savedBaseUrl = process.env.LEARNING_STUDIO_AI_BASE_URL;
  if (options.failEndpoint && savedBaseUrl) {
    process.env.LEARNING_STUDIO_AI_BASE_URL = `${savedBaseUrl.replace(/\/+$/, "")}/fail-injection-404`;
  }
  const dataRoot = await mkdtemp(join(tmpdir(), "learning-studio-real-data-"));
  tempDataRoots.push(dataRoot);
  try {
    return await buildServer({ catalog: new FileCourseCatalog(dataRoot), runtimeRoot: STABLE_RUNTIME });
  } finally {
    if (options.failEndpoint && savedBaseUrl !== undefined) {
      process.env.LEARNING_STUDIO_AI_BASE_URL = savedBaseUrl;
    }
  }
}

/** 由幂等键确定性派生的 courseId（与服务端 courseIdFromKey 同式，用于断言目录级状态）。 */
async function courseIdOfKey(key: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return `c${createHash("sha256").update(`syllabus-course:${key}`).digest("hex").slice(0, 16)}`;
}

/** 任意写端点的幂等 POST（同键同体重放免 AI 费用）。 */
async function postJson(app: App, url: string, key: string, payload: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.inject({ method: "POST", url, headers: { "idempotency-key": key }, payload });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

async function generateSyllabus(
  app: App,
  key: string,
  payload: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  return postJson(app, "/api/authoring/syllabus/generate", key, payload);
}

/**
 * 真实 provider 对大纲生成是外呼直通（无内部重试）；代理限流/瞬时故障以 503 透出。
 * 同键同体重放在设计上安全（fail-closed 无持久化、courseId 由键派生、已存在则免
 * 费重放），故仅对 503 做有界重试（退避 15s/30s），其余状态码立即交由调用方断言。
 */
async function postResilient(
  app: App,
  url: string,
  key: string,
  payload: Record<string, unknown>,
  label: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  let last = await postJson(app, url, key, payload);
  for (let attempt = 1; attempt <= 2 && last.status === 503; attempt += 1) {
    console.warn(`[real-acceptance] ${label} 503 (${JSON.stringify(last.body).slice(0, 200)}) — retry ${attempt}/2 after ${attempt * 15}s`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 15_000));
    last = await postJson(app, url, key, payload);
  }
  return last;
}

async function generateSyllabusResilient(
  app: App,
  key: string,
  payload: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  return postResilient(app, "/api/authoring/syllabus/generate", key, payload, "generate");
}

async function pollJob(app: App, courseId: string, jobId: string, timeoutMs = 240_000): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const poll = await app.inject({ method: "GET", url: `/api/courses/${courseId}/generation-jobs/${jobId}` });
    const body = poll.json() as Record<string, unknown>;
    if (body.status === "succeeded" || body.status === "failed") return body;
    if (Date.now() > deadline) throw new Error(`generation job timeout: ${JSON.stringify(body).slice(0, 400)}`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** overview 失败时的现场证据：课程目录内容 + course.json 头部。 */
async function courseDirEvidence(courseId: string): Promise<string> {
  const dir = join(STABLE_RUNTIME, "syllabus", courseId);
  const entries = await readdir(dir).catch((error: unknown) => [`<readdir failed: ${String(error)}>`]);
  const courseJson = existsSync(join(dir, "course.json"))
    ? (await readFile(join(dir, "course.json"), "utf8")).slice(0, 200)
    : "<course.json missing>";
  return `dir(${courseId})=${JSON.stringify(entries)} course.json=${courseJson}`;
}

/**
 * 2026-09-15 的存量夹具课程是否在本运行时（以咖啡课已激活为准）。空目录首跑时不存在：
 * 依赖这些夹具的用例整体跳过——shim 课程按设计无法生成版本，重建夹具只会白付大纲生成。
 */
async function hasLegacyFixtures(): Promise<boolean> {
  return existsSync(join(STABLE_RUNTIME, "syllabus", await courseIdOfKey("real-coffee"), "current.json"));
}

/**
 * 课程的持久化大纲内容原文：未激活 = draft.json；已激活（draft 已被消费）=
 * current.json 指向的 rev-N/content.json。续跑断言以此为准，不依赖 generate
 * 重放响应（已激活课程的创建键重放按产品语义返回 409）。
 */
async function courseOutlineRaw(courseId: string): Promise<string> {
  const courseDir = join(STABLE_RUNTIME, "syllabus", courseId);
  const draftPath = join(courseDir, "draft.json");
  if (existsSync(draftPath)) return readFile(draftPath, "utf8");
  const pointer = JSON.parse(await readFile(join(courseDir, "current.json"), "utf8")) as { revisionNumber?: number };
  expect(pointer.revisionNumber, `${courseId} 既无 draft 也无有效 current 指针`).toBeGreaterThan(0);
  return readFile(join(courseDir, `rev-${pointer.revisionNumber}`, "content.json"), "utf8");
}

/** 指定 blueprint 目录下已提交的快照（snap-* 目录）。 */
async function committedSnapshotsIn(blueprintDir: string): Promise<string[]> {
  return (await readdir(blueprintDir).catch(() => [])).filter((entry) => entry.startsWith("snap-"));
}

/** 落盘 Job 存储里某业务身份的 Job 数（jobs.jsonl 按 jobId 取末条，与 GenerationJobStore 一致）。 */
async function countJobs(courseId: string, blueprintId: string): Promise<number> {
  const raw = await readFile(join(STABLE_RUNTIME, "authoring", "jobs.jsonl"), "utf8").catch(() => "");
  const latest = new Map<string, { courseId: string; blueprintId: string }>();
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const record = JSON.parse(line) as { jobId: string; courseId: string; blueprintId: string };
      latest.set(record.jobId, record);
    } catch {
      // 末行半写：跳过
    }
  }
  return [...latest.values()].filter((job) => job.courseId === courseId && job.blueprintId === blueprintId).length;
}

type VersionEntry = {
  blueprintId: string;
  hasSnapshot: boolean;
  completed: boolean;
  generationStatus: string;
  generationJobId?: string;
};

async function readVersions(app: App, courseId: string): Promise<VersionEntry[]> {
  const res = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
  expect(res.statusCode, `versions: ${res.body.slice(0, 300)}`).toBe(200);
  return res.json().versions;
}

/**
 * 让指定版本的快照就位（续跑安全；Eager 时序下 v1 由激活调度、v2 由完成调度，这里不主动
 * POST generation）：已有快照 → 直接返回；Job 已失败 → 用自有幂等键重试原 Job；
 * queued/running（上次运行中断后续跑）→ 等待。终态须为 succeeded，其余响亮报错。
 */
async function ensureVersionReady(app: App, courseId: string, blueprintId: string, timeoutMs = 540_000): Promise<string> {
  const current = (
    await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` })
  ).json().current as { syllabusRevisionId: string };
  const blueprintDir = join(STABLE_RUNTIME, "versions", courseId, current.syllabusRevisionId, blueprintId);
  const existing = await committedSnapshotsIn(blueprintDir);
  if (existing.length > 0) return existing[0];
  const entry = (await readVersions(app, courseId)).find((version) => version.blueprintId === blueprintId);
  expect(entry?.generationJobId, `${blueprintId} 应已有预生成 Job（激活 / 完成即调度）`).toBeTruthy();
  if (entry!.generationStatus === "failed") {
    const retried = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/generation-jobs/${entry!.generationJobId}/retry`,
      headers: { "idempotency-key": `real-retry-${courseId}-${blueprintId}-${RUN_STAMP}` }
    });
    expect(retried.statusCode, `retry: ${retried.body.slice(0, 300)}`).toBe(200);
  }
  const terminal = await pollJob(app, courseId, entry!.generationJobId!, timeoutMs);
  expect(terminal.status, `${blueprintId} Job 终态: ${JSON.stringify(terminal).slice(0, 500)}`).toBe("succeeded");
  for (let i = 0; ; i++) {
    const snapshots = await committedSnapshotsIn(blueprintDir);
    if (snapshots.length > 0) return snapshots[0];
    if (i >= 60) throw new Error(`${blueprintId} 快照未在预期时间内出现 | ${await courseDirEvidence(courseId)}`);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
}

/** 服务端题目原卷（验收 harness 拥有 runtime fs 权限）：bindingId → 可判对的答案。 */
function correctAnswerOf(questions: Array<Record<string, unknown>>): (questionId: string) => unknown {
  const byId = new Map(questions.map((question) => [question.id as string, question]));
  return (questionId: string): unknown => {
    const question = byId.get(questionId);
    if (!question) throw new Error(`question ${questionId} not found in questions.json`);
    if ("correctChoiceId" in question) return question.correctChoiceId;
    if ("correctChoiceIds" in question) return question.correctChoiceIds;
    if ("accepted" in question) return (question.accepted as { values: string[] }).values[0];
    return true; // self-check / recall-prompt：服务端按类型给结果
  };
}

/** 跨用例共享状态（vitest 同文件按序执行；稳定 runtime 下重跑可从任意断点续）。 */
const ctx: {
  courseJlpt?: string;
  courseCoffee?: string;
  coffeeRevisionId?: string;
  coffeeSnapshotId?: string;
} = {};
describe.skipIf(!RUN_REAL && !REHEARSAL)(REHEARSAL ? "【彩排·非真实验收】provider 主链验收脚本自检" : "真实 provider 主链验收（MVP 收口 2026-09-15）", () => {
  it.skipIf(REHEARSAL)("requires a configured real provider", { timeout: 10_000 }, () => {
    expect(process.env.LEARNING_STUDIO_AI_BASE_URL, "LEARNING_STUDIO_AI_BASE_URL 未配置（.env 缺失？）").toBeTruthy();
    expect(process.env.LEARNING_STUDIO_AI_MODEL).toBeTruthy();
  });

  it(
    "两阶段大纲：Contract 失败 fail-closed；成功时 Contract→大纲，双课程生成且互不污染",
    { timeout: 600_000 },
    async (test) => {
      if (!(await hasLegacyFixtures())) return test.skip("2026-09-15 存量夹具课程不在本运行时（依赖 shim 建课，无法生成版本）");
      // --- 失败注入：同 host 不存在路径 → 真实 HTTP 失败 → 503 AI_UNAVAILABLE，零持久化 ---
      const failCourseId = await courseIdOfKey("real-fail-closed");
      const badApp = await makeRealApp({ failEndpoint: true });
      const failed = await generateSyllabus(badApp, "real-fail-closed", { userBrief: "我想学日语五十音" });
      expect(failed.status).toBe(503);
      expect(failed.body.code).toBe("AI_UNAVAILABLE");
      expect(
        existsSync(join(STABLE_RUNTIME, "syllabus", failCourseId)),
        "Contract 阶段失败后不得持久化该课程（含大纲阶段产物）"
      ).toBe(false);
      await badApp.close();

      // --- 课程 A：JLPT（污染源课程，验证其自身合同是日语域的） ---
      const app = await makeRealApp();
      const jlpt = await generateSyllabusResilient(app, "real-jlpt", {
        userBrief: "我想从零备考 JLPT 日语 N5：假名、基础语法和自我介绍"
      });
      // 201 = 新生成/未激活重放；409「已激活过课程」= 续跑时产品语义正确的防重放
      expect(jlpt.status, `JLPT generate: ${JSON.stringify(jlpt.body).slice(0, 300)}`).toBe(201);
      ctx.courseJlpt = (jlpt.body.courseId as string) ?? (await courseIdOfKey("real-jlpt"));
      const jlptOutlineRaw = await courseOutlineRaw(ctx.courseJlpt);
      expect(JSON.parse(jlptOutlineRaw).teachingNorms.requiredContentSections.length).toBeGreaterThan(0);
      expect(jlptOutlineRaw).toMatch(/日语|假名|JLPT/);

      // 课间间隔：降低代理限流概率
      await new Promise((resolve) => setTimeout(resolve, 10_000));

      // --- 课程 B：咖啡冲煮 + 参考资料（非语言/非代码/非金融域） ---
      const coffee = await generateSyllabusResilient(app, "real-coffee", {
        userBrief:
          "我想学手冲咖啡入门：豆种、研磨度、水温与注水。课程必须完全围绕参考资料中的『青石三问』冲煮法展开，每个版本都用它组织练习。",
        references: [
          {
            label: "青石三问冲煮法",
            content:
              "『青石三问』是本课程唯一使用的冲煮方法论：每次注水前依次自问 (1)豆子今天研磨到多细 (2)水温比上次高还是低 (3)这一段注水画圈还是定点。三个问题答完才允许继续注水。课程所有练习、复盘检查点与小测验都必须围绕青石三问设计，不得引入其他冲煮流派。"
          }
        ]
      });
      expect(
        coffee.status === 201 || (coffee.status === 409 && coffee.body.code === "IDEMPOTENCY_KEY_REUSED"),
        `coffee generate: ${JSON.stringify(coffee.body).slice(0, 300)}`
      ).toBe(true);
      ctx.courseCoffee = (coffee.body.courseId as string) ?? (await courseIdOfKey("real-coffee"));

      // 参考资料持久化证据：draft.json（未激活）或已激活 rev-N content.json
      const coffeeOutlineRaw = await courseOutlineRaw(ctx.courseCoffee);
      expect(JSON.parse(coffeeOutlineRaw).references?.[0]?.content ?? "").toContain(GROUNDING_TOKEN);

      // --- 模板污染检查：课程 B 不得出现 JLPT/CFA/Python 工件 ---
      expect(coffeeOutlineRaw, "非语言课程不得含假名").not.toMatch(KANA_RE);
      for (const term of POLLUTION_TERMS) expect(coffeeOutlineRaw, `不得出现模板术语 ${term}`).not.toMatch(term);
      const coffeeSections = (JSON.parse(coffeeOutlineRaw).teachingNorms?.requiredContentSections ?? []).join("|");
      expect(coffeeSections).not.toMatch(/假名|语法卡|片假名|平假名/);
      expect(coffeeOutlineRaw).toMatch(/咖啡|冲煮|手冲/); // 且确实是一门咖啡课
      await app.close();
    }
  );

  it(
    "激活保留参考资料；Version 生成失败不污染快照，retry 成功且内容被参考资料 grounding",
    { timeout: 720_000 },
    async (test) => {
      if (!(await hasLegacyFixtures())) return test.skip("2026-09-15 存量夹具课程不在本运行时（依赖 shim 建课，无法生成版本）");
      expect(ctx.courseCoffee, "依赖用例 1").toBeTruthy();
      const app = await makeRealApp();

      // --- 激活课程 B（续跑语义：已激活则直接读 current，避免同键异体 409）---
      const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${ctx.courseCoffee}/syllabus` });
      expect(overview.statusCode, `overview: ${JSON.stringify(overview.json())} | ${await courseDirEvidence(ctx.courseCoffee!)}`).toBe(200);
      const overviewBody = overview.json() as {
        current: { syllabusRevisionId: string; content: { references?: Array<{ content: string }> } } | null;
        expectedCurrentSyllabusRevisionId: string | null;
        draft: { draftRevision: number } | null;
      };
      let activatedHere = false;
      if (overviewBody.current === null) {
        // Eager 时序（2026-09-24）：激活即预生成 v1。在 provider 失效的实例上激活——激活照常
        // 成功，v1 Job 落盘后以可见失败收场（persist-then-fail），不产生任何快照。
        const badApp = await makeRealApp({ failEndpoint: true });
        const activated = await badApp.inject({
          method: "POST",
          url: `/api/authoring/courses/${ctx.courseCoffee}/syllabus/activate`,
          headers: { "idempotency-key": "real-activate" },
          payload: {
            expectedCurrentSyllabusRevisionId: overviewBody.expectedCurrentSyllabusRevisionId,
            expectedDraftRevision: overviewBody.draft?.draftRevision ?? 0
          }
        });
        expect(activated.statusCode, `activate: ${JSON.stringify(activated.json()).slice(0, 300)}`).toBe(200);
        expect(activated.json().firstVersionPrefetch).toMatchObject({ blueprintId: "v1", outcome: "scheduled" });
        const failedJob = await pollJob(badApp, ctx.courseCoffee!, activated.json().firstVersionPrefetch.jobId as string, 60_000);
        expect(failedJob.status).toBe("failed");
        const attempts = failedJob.attempts as Array<{ errorCode?: string }>;
        expect(attempts.at(-1)?.errorCode).toBeTruthy();
        await badApp.close();
        overviewBody.current = activated.json().overview.current;
        activatedHere = true;
      }
      const coffeeCurrent = overviewBody.current;
      expect(coffeeCurrent, "课程 B 应已激活").not.toBeNull();
      ctx.coffeeRevisionId = coffeeCurrent!.syllabusRevisionId;
      expect(coffeeCurrent!.content.references?.[0]?.content ?? "").toContain(GROUNDING_TOKEN);
      await app.close();

      const blueprintDir = join(STABLE_RUNTIME, "versions", ctx.courseCoffee!, ctx.coffeeRevisionId!, "v1");
      const committedSnapshots = (): Promise<string[]> => committedSnapshotsIn(blueprintDir);

      // --- v1 就位（仅在尚无快照时；重跑续跑时跳过，保持断点语义）：
      // 失败的生成不留下任何快照；从课程级入口 retry 原 Job（自有幂等键）→ 真实生成成功 ---
      if ((await committedSnapshots()).length === 0) {
        const retryApp = await makeRealApp();
        expect(await committedSnapshots(), "失败的生成不得留下任何快照").toEqual([]);
        if (activatedHere) {
          const v1 = (await readVersions(retryApp, ctx.courseCoffee!)).find((entry) => entry.blueprintId === "v1");
          expect(v1).toMatchObject({ hasSnapshot: false, generationStatus: "failed" });
        }
        await ensureVersionReady(retryApp, ctx.courseCoffee!, "v1");
        await retryApp.close();
      }

      // --- 快照就位（retry 已断言 succeeded；此处读取落盘产物）---
      const finishApp = await makeRealApp();
      for (let i = 0; ; i++) {
        const snapshots = await committedSnapshots();
        if (snapshots.length > 0) {
          ctx.coffeeSnapshotId = snapshots[0];
          break;
        }
        if (i >= 60) throw new Error(`v1 快照未在预期时间内出现 | ${await courseDirEvidence(ctx.courseCoffee!)}`);
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }

      const snapshotDir = join(blueprintDir, ctx.coffeeSnapshotId!);
      const contentRaw = await readFile(join(snapshotDir, "content.json"), "utf8");
      const questionsRaw = await readFile(join(snapshotDir, "questions.json"), "utf8");
      expect(contentRaw, "参考资料中的方法必须贯穿 Version 内容").toContain(GROUNDING_TOKEN);
      expect(contentRaw).not.toMatch(KANA_RE);
      for (const term of POLLUTION_TERMS) {
        expect(`${contentRaw}${questionsRaw}`, `Version 内容不得出现模板术语 ${term}`).not.toMatch(term);
      }
      const blockTypes = [...contentRaw.matchAll(/"type":"([a-z-]+)"/g)].map((match) => match[1]);
      expect(blockTypes).not.toContain("kana-grid");
      expect(blockTypes).not.toContain("grammar-pattern");
      expect(blockTypes).not.toContain("code");

      const versions = await finishApp.inject({ method: "GET", url: `/api/courses/${ctx.courseCoffee}/versions` });
      expect(versions.json().versions[0]).toMatchObject({ blueprintId: "v1", hasSnapshot: true });
      await finishApp.close();
    }
  );

  it(
    "学习链路：生成视图不泄答案 → 断点恢复 → 全部完成 → 解锁 v2 → 已完成版本锁定",
    { timeout: 1_200_000 },
    async (test) => {
      if (!(await hasLegacyFixtures())) return test.skip("2026-09-15 存量夹具课程不在本运行时（依赖 shim 建课，无法生成版本）");
      expect(ctx.coffeeSnapshotId, "依赖用例 2").toBeTruthy();
      const app = await makeRealApp();

      const created = await app.inject({
        method: "POST",
        url: "/api/learning/sessions",
        headers: { "idempotency-key": "real-sess" },
        payload: { courseId: ctx.courseCoffee, blueprintId: "v1" }
      });
      const versionsBefore = (await app.inject({ method: "GET", url: `/api/courses/${ctx.courseCoffee}/versions` }))
        .json()
        .versions as Array<{ blueprintId: string; completed: boolean }>;
      const alreadyCompleted = versionsBefore.find((entry) => entry.blueprintId === "v1")?.completed === true;

      if (!alreadyCompleted) {
        expect(created.statusCode).toBe(201);
        const sessionId = created.json().session.sessionId as string;

        const view = (await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` })).json();
        expect(JSON.stringify(view), "学习视图不得泄露正确答案").not.toContain("correctChoiceId");
        expect((view.activities as unknown[]).length).toBeGreaterThan(0);
        // Eager 时序：学习页零触发——建会话与读取视图之后，v1 的 Job 数不变、v2 尚无 Job
        expect(await countJobs(ctx.courseCoffee!, "v1")).toBe(1);
        expect(await countJobs(ctx.courseCoffee!, "v2")).toBe(0);

        // 服务端题目原卷（验收 harness 拥有 runtime fs 权限）：bindingId → 可判对的答案
        const snapshotDir = join(STABLE_RUNTIME, "versions", ctx.courseCoffee!, ctx.coffeeRevisionId!, "v1", ctx.coffeeSnapshotId!);
        const content = JSON.parse(await readFile(join(snapshotDir, "content.json"), "utf8")) as {
          activities: Array<{ id: string; questionBindings: Array<{ bindingId: string; questionId: string; required: boolean }> }>;
        };
        const questions = JSON.parse(await readFile(join(snapshotDir, "questions.json"), "utf8")) as {
          questions: Array<Record<string, unknown>>;
        };
        const byId = new Map(questions.questions.map((question) => [question.id as string, question]));
        const correctAnswer = (questionId: string): unknown => {
          const question = byId.get(questionId);
          if (!question) throw new Error(`question ${questionId} not found in questions.json`);
          if ("correctChoiceId" in question) return question.correctChoiceId;
          if ("correctChoiceIds" in question) return question.correctChoiceIds;
          if ("accepted" in question) return (question.accepted as { values: string[] }).values[0];
          return true; // self-check / recall-prompt：服务端按类型给结果
        };

        // --- 断点恢复：只答第一道 required 题 → 会话持久化部分进度与 lastActivityId ---
        const withRequired = content.activities.find((activity) => activity.questionBindings.some((binding) => binding.required));
        if (withRequired) {
          const first = withRequired.questionBindings.find((binding) => binding.required)!;
          const attempt = await app.inject({
            method: "POST",
            url: `/api/learning/sessions/${sessionId}/question-bindings/${first.bindingId}/attempts`,
            payload: { answer: correctAnswer(first.questionId) }
          });
          expect(attempt.json().result).toBe("correct");
          const resumed = (await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` })).json();
          expect(resumed.session.lastActivityId).toBe(withRequired.id);
          const entry = (resumed.session.activityProgress as Array<{ activityId: string; state: string }>).find(
            (item) => item.activityId === withRequired.id
          );
          expect(entry?.state).not.toBe("not-started");
        }

        // --- 全部 required 答对 → 显式完成各 Activity → 完成版本 → 解锁 v2 ---
        for (const activity of content.activities) {
          for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
            const attempt = await app.inject({
              method: "POST",
              url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
              payload: { answer: correctAnswer(binding.questionId) }
            });
            expect(attempt.json().result, `binding ${binding.bindingId} 应可判对`).toMatch(/correct|self-checked|recalled/);
          }
          const done = await app.inject({
            method: "POST",
            url: `/api/learning/sessions/${sessionId}/activities/${activity.id}/complete`
          });
          expect(done.statusCode, `activity ${activity.id} 完成被拒：${String(done.body).slice(0, 200)}`).toBe(200);
        }
        const completed = await app.inject({
          method: "POST",
          url: `/api/learning/sessions/${sessionId}/complete-version`
        });
        expect(completed.statusCode, `complete-version: ${String(completed.body).slice(0, 300)}`).toBe(200);
        expect(completed.json().nextBlueprintId).toBe("v2");
        // Eager 时序：完成即调度紧邻的 v2（唯一 Job）；v1 的 Job 数全程不变
        expect(await countJobs(ctx.courseCoffee!, "v1")).toBe(1);
        expect(await countJobs(ctx.courseCoffee!, "v2")).toBe(1);
        const scheduled = (await readVersions(app, ctx.courseCoffee!)).find((entry) => entry.blueprintId === "v2");
        expect(["queued", "running", "succeeded"]).toContain(scheduled?.generationStatus);
      }

      // --- 终态断言（首轮与续跑一致）---
      const versions = (await app.inject({ method: "GET", url: `/api/courses/${ctx.courseCoffee}/versions` })).json()
        .versions as VersionEntry[];
      expect(versions.find((entry) => entry.blueprintId === "v1")).toMatchObject({ completed: true });
      expect(versions.find((entry) => entry.blueprintId === "v2")).toMatchObject({ completed: false });
      if (!alreadyCompleted) {
        // v2 的真实生成已随完成调度开始（调度即计费）：等到终态，不把在途任务留给下一个实例
        const v2JobId = versions.find((entry) => entry.blueprintId === "v2")!.generationJobId!;
        const v2Terminal = await pollJob(app, ctx.courseCoffee!, v2JobId, 540_000);
        expect(v2Terminal.status, `v2 Job 终态: ${JSON.stringify(v2Terminal).slice(0, 500)}`).toBe("succeeded");
      }

      // 已完成版本 MVP 拒绝重入（VERSION_LOCKED）
      const reentry = await app.inject({
        method: "POST",
        url: "/api/learning/sessions",
        headers: { "idempotency-key": "real-reenter" },
        payload: { courseId: ctx.courseCoffee, blueprintId: "v1" }
      });
      expect(reentry.statusCode).toBe(409);
      expect(reentry.json().code).toBe("VERSION_LOCKED");
      await app.close();
    }
  );

  it(
    "复习分轨·存量课程（可选场景）：复习轨道上线前完成的版本不派生复习项，三个入口如实为空",
    { timeout: 60_000 },
    async (test) => {
      if (!(await hasLegacyFixtures())) return test.skip("2026-09-15 存量夹具课程不在本运行时（依赖 shim 建课，无法生成版本）");
      // 咖啡课 v1 完成于 2026-09-15，早于复习轨道（2026-09-21 落地）——完成钩子当时不存在，
      // 运行时至今没有 review/ 目录。这是存量数据的既定事实而非回归：系统不回填、不虚构。
      // 完成触发的真实派生见下一条 Eager 用例（本次运行内完成的新课程）。
      expect(ctx.courseCoffee, "依赖用例 2").toBeTruthy();
      const app = await makeRealApp();

      const summary = await app.inject({ method: "GET", url: `/api/review/courses/${ctx.courseCoffee}/summary` });
      expect(summary.statusCode, `review summary: ${String(summary.body).slice(0, 300)}`).toBe(200);
      expect(summary.json()).toMatchObject({ pending: 0, due: 0, mastered: 0, needsReview: 0, wrongAnswerOpen: 0 });

      const queue = await app.inject({ method: "GET", url: `/api/review/courses/${ctx.courseCoffee}/queue` });
      expect(queue.statusCode).toBe(200);
      expect(queue.json().entries).toEqual([]);

      const drill = await app.inject({
        method: "POST",
        url: "/api/review/sessions",
        headers: { "idempotency-key": `real-review-drill-${RUN_STAMP}`, "Content-Type": "application/json" },
        payload: { courseId: ctx.courseCoffee, mode: "wrong-answer" }
      });
      expect(drill.statusCode).toBe(404);
      expect(drill.json().code).toBe("REVIEW_QUEUE_EMPTY");
      await app.close();
    }
  );

  it(
    "Eager 时序与 Activity 教学页：激活即建 v1 Job → 失败可见可重试 → 学习页零新增 → 完成即建 v2 Job；锚点题 / AI 判定 / 降级",
    { timeout: 1_800_000 },
    async () => {
      // 全新课程，走正式建课路径：seed → Contract → 确认 → 从 Contract 生成大纲 → 激活。
      // 不走 userBrief shim（POST /api/authoring/syllabus/generate）：它产出「provisional 大纲 +
      // 未批准 Contract Draft」，激活后 v1 以 CONTRACT_NOT_APPROVED 失败且不可重试（2026-12-20
      // 实测；该次课程 c3a2ce4eedb170522 留在运行时作证据）。固定键 → 中断后重跑从断点续，
      // 不重复支付已完成的 AI 调用。
      const key = "real-eager-course";
      const courseId = await courseIdOfKey(`${key}-ck`);
      const note = (message: string): void => console.warn(`[real-acceptance] ${message}`);
      const app = await makeRealApp();

      const seeded = await postResilient(
        app,
        "/api/authoring/contract/generate",
        `${key}-ck`,
        { seed: "我想从零学天文入门：月亮为什么有圆缺、日食月食是怎么发生的、四季又是怎么来的" },
        "contract"
      );
      // 201 = 首次生成 / 草稿仍在的重放；409 IDEMPOTENCY_KEY_REUSED = 已批准过（草稿已删）的续跑
      if (seeded.status === 409) expect(seeded.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
      else expect(seeded.status, `contract: ${JSON.stringify(seeded.body).slice(0, 300)}`).toBe(201);
      const contract = (await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/contract` })).json() as {
        status: "draft" | "approved";
        draftRevision: number;
        contractRevisionId?: string;
      };
      let contractRevisionId: string;
      if (contract.status === "approved") {
        contractRevisionId = contract.contractRevisionId!;
      } else {
        const approved = await postJson(app, `/api/authoring/courses/${courseId}/contract/approve`, `${key}-ca`, {
          expectedDraftRevision: contract.draftRevision
        });
        expect(approved.status, `approve: ${JSON.stringify(approved.body).slice(0, 300)}`).toBe(200);
        contractRevisionId = approved.body.contractRevisionId as string;
      }
      const syllabus = await postResilient(
        app,
        `/api/authoring/courses/${courseId}/syllabus/generate`,
        `${key}-ok`,
        { contractRevisionId },
        "outline"
      );
      // 201 = 新生成 / 未激活重放；409 SYLLABUS_LOCKED = 已激活课程的续跑
      if (syllabus.status === 409) expect(syllabus.body.code).toBe("SYLLABUS_LOCKED");
      else expect(syllabus.status, `outline: ${JSON.stringify(syllabus.body).slice(0, 300)}`).toBe(201);
      const outline = JSON.parse(await courseOutlineRaw(courseId)) as { teachingNorms: { requiredContentSections: unknown[] } };
      expect(outline.teachingNorms.requiredContentSections.length).toBeGreaterThan(0);
      type Overview = {
        current: { syllabusRevisionId: string } | null;
        expectedCurrentSyllabusRevisionId: string | null;
        draft: { draftRevision: number } | null;
      };
      const overviewOf = async (instance: App): Promise<Overview> =>
        (await instance.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` })).json() as Overview;
      const overviewBefore = await overviewOf(app);

      // --- 激活即冻结、即建 v1 Job。在 provider 失效的实例上激活：Job 落盘后以可见失败收场 ---
      if (overviewBefore.current === null) {
        const badApp = await makeRealApp({ failEndpoint: true });
        const activateUrl = `/api/authoring/courses/${courseId}/syllabus/activate`;
        const payload = {
          expectedCurrentSyllabusRevisionId: overviewBefore.expectedCurrentSyllabusRevisionId,
          expectedDraftRevision: overviewBefore.draft?.draftRevision ?? 0
        };
        const activated = await badApp.inject({ method: "POST", url: activateUrl, headers: { "idempotency-key": `${key}-activate` }, payload });
        expect(activated.statusCode, `activate: ${activated.body.slice(0, 300)}`).toBe(200);
        expect(activated.json().firstVersionPrefetch).toMatchObject({ blueprintId: "v1", outcome: "scheduled" });
        const v1JobId = activated.json().firstVersionPrefetch.jobId as string;
        expect(v1JobId).toMatch(/^job-/);
        // 尚未发起任何页面 / 手动生成请求，v1 已有且仅有一个 Job
        expect(await countJobs(courseId, "v1")).toBe(1);
        // 激活即冻结：换键再次激活被拒
        const frozen = await badApp.inject({ method: "POST", url: activateUrl, headers: { "idempotency-key": `${key}-activate-again` }, payload });
        expect(frozen.statusCode).toBe(409);
        expect(frozen.json().code).toBe("SYLLABUS_LOCKED");
        const failedJob = await pollJob(badApp, courseId, v1JobId, 60_000);
        expect(failedJob.status).toBe("failed");
        const failedAttempts = failedJob.attempts as Array<{ errorCode?: string }>;
        // provider 不可用 → 可见、可重试的 AI_UNAVAILABLE（design §5 双路径纪律：persist-then-fail）
        expect(failedAttempts.at(-1)?.errorCode, JSON.stringify(failedJob).slice(0, 500)).toBe("AI_UNAVAILABLE");
        // 失败可见、课程仍在：v1 携带失败 Job 与原因，且没有任何快照
        const [failedEntry] = (await readVersions(badApp, courseId)).filter((entry) => entry.blueprintId === "v1");
        expect(failedEntry).toMatchObject({ hasSnapshot: false, generationStatus: "failed", generationJobId: v1JobId });
        note(`activation scheduled v1 job ${v1JobId}; provider failure surfaced as ${failedAttempts.at(-1)?.errorCode}`);
        await badApp.close();
      }
      const current = (await overviewOf(app)).current;
      expect(current, "课程应已激活").not.toBeNull();
      const revisionId = current!.syllabusRevisionId;
      // 大纲版本数由真实生成决定：只有一个版本时没有「完成后调度下一版」可验收
      const versionCount = (JSON.parse(await courseOutlineRaw(courseId)) as { versionBlueprints: unknown[] }).versionBlueprints.length;
      note(`outline: ${versionCount} versions`);
      await app.close();

      // --- 从课程级入口重试原 Job → 真实生成成功（续跑：已有快照则跳过，不重复支付）---
      const retryApp = await makeRealApp();
      const began = Date.now();
      const snapshotId = await ensureVersionReady(retryApp, courseId, "v1");
      note(`v1 snapshot ${snapshotId} ready (${Math.round((Date.now() - began) / 1000)}s incl. any resume wait)`);
      await retryApp.close();

      // --- Activity 教学页（2026-09-22 切片）的真实产物 ---
      const snapshotDir = join(STABLE_RUNTIME, "versions", courseId, revisionId, "v1", snapshotId);
      const content = JSON.parse(await readFile(join(snapshotDir, "content.json"), "utf8")) as {
        activities: Array<{
          id: string;
          contentBlocks: Array<{ id: string }>;
          questionBindings: Array<{ bindingId: string; questionId: string; placement: "activity-end" | { anchorBlockId: string }; required: boolean }>;
        }>;
      };
      const questions = JSON.parse(await readFile(join(snapshotDir, "questions.json"), "utf8")) as {
        questions: Array<{ id: string; type: string; prompt: string; accepted?: { values: string[] }; aiEnhanceFeedback?: boolean }>;
      };
      const bindings = content.activities.flatMap((activity) => activity.questionBindings.map((binding) => ({ activity, binding })));
      const byId = new Map(questions.questions.map((question) => [question.id, question]));
      const anchored = bindings.filter(({ binding }) => typeof binding.placement === "object");
      const aiEnhance = bindings.filter(({ binding }) => byId.get(binding.questionId)?.aiEnhanceFeedback === true);
      // 提示词对锚点题 / aiEnhance 是条件引导（「需要立即回忆」的微型题 / 契约允许自由文本时），
      // 不要求每版出现：这里记录数量作为证据，并校验已出现者的结构。
      note(
        `v1 artifacts: activities=${content.activities.length} bindings=${bindings.length} anchored=${anchored.length} aiEnhanceShortAnswer=${aiEnhance.length} questions=${questions.questions.length}`
      );
      expect(content.activities.length).toBeGreaterThan(0);
      for (const { activity, binding } of anchored) {
        expect(activity.contentBlocks.map((block) => block.id)).toContain((binding.placement as { anchorBlockId: string }).anchorBlockId);
      }

      // --- 学习页零触发 + AI 增强判定 / 降级（design 2026-09-22 §11.3-4）---
      const learnApp = await makeRealApp();
      const alreadyCompleted = (await readVersions(learnApp, courseId)).find((entry) => entry.blueprintId === "v1")?.completed === true;
      if (!alreadyCompleted) {
        const created = await learnApp.inject({
          method: "POST",
          url: "/api/learning/sessions",
          headers: { "idempotency-key": `${key}-sess` },
          payload: { courseId, blueprintId: "v1" }
        });
        // 201 = 新建；200 = 续跑时同键返回未结束会话
        expect([200, 201], `session: ${created.body.slice(0, 300)}`).toContain(created.statusCode);
        const sessionId = created.json().session.sessionId as string;
        const view = (await learnApp.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` })).json();
        expect(JSON.stringify(view), "学习视图不得泄露正确答案").not.toContain("correctChoiceId");
        // 进入学习页（建会话 + 读取视图）不新增任何 generation 请求
        expect(await countJobs(courseId, "v1")).toBe(1);
        expect(await countJobs(courseId, "v2")).toBe(0);

        if (aiEnhance.length > 0) {
          const { binding } = aiEnhance[0]!;
          const question = byId.get(binding.questionId)!;
          // 语义正确但字面不匹配：rule 判错，交给 AI 语义判定
          const paraphrase = `我的回答是：${question.accepted!.values[0]}`;
          const attemptUrl = `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`;
          // provider 不可用 → 降级为 rule 结果，提交成功并标注 judgedBy:"rule"
          const degradedApp = await makeRealApp({ failEndpoint: true });
          const degraded = await degradedApp.inject({ method: "POST", url: attemptUrl, payload: { answer: paraphrase } });
          expect(degraded.statusCode).toBe(200);
          expect(degraded.json()).toMatchObject({ result: "incorrect", judgedBy: "rule" });
          await degradedApp.close();
          // 真实 provider → AI 判 correct，响应标注 judgedBy:"ai"
          const judged = await learnApp.inject({ method: "POST", url: attemptUrl, payload: { answer: paraphrase } });
          expect(judged.statusCode, judged.body.slice(0, 300)).toBe(200);
          expect(judged.json()).toMatchObject({ result: "correct", judgedBy: "ai" });
          note(`ai-enhanced judging via learning API: degraded=rule/incorrect, real=ai/correct`);
        } else if (REHEARSAL) {
          note(`rehearsal: fake chain has no aiEnhance short-answer (${anchored.length} anchored binding(s) checked structurally)`);
        } else {
          // 该版本未产出 aiEnhance 简答：直接对判定模块做一次真实调用，验证 JUDGE 提示词与真实 provider 的契约
          const shortAnswer = questions.questions.find((question) => question.type === "short-answer");
          expect(shortAnswer, "版本中应有简答题").toBeTruthy();
          const judge = createAnswerJudgeFromEnv(process.env);
          const verdict = await judge!.judge({
            prompt: shortAnswer!.prompt,
            acceptedValues: shortAnswer!.accepted!.values,
            answer: `我的回答是：${shortAnswer!.accepted!.values[0]}`
          });
          expect(verdict.verdict).toBe("correct");
          note(`no aiEnhance short-answer in this version; judge module verified directly: ${verdict.verdict}`);
        }

        // --- 全部 required 答对 → 显式完成各 Activity → 完成版本 → 完成即调度 v2 ---
        const correctAnswer = correctAnswerOf(questions.questions as Array<Record<string, unknown>>);
        for (const activity of content.activities) {
          for (const binding of activity.questionBindings.filter((entry) => entry.required)) {
            const attempt = await learnApp.inject({
              method: "POST",
              url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
              payload: { answer: correctAnswer(binding.questionId) }
            });
            expect(attempt.json().result, `binding ${binding.bindingId} 应可判对`).toMatch(/correct|self-checked|recalled/);
          }
          const done = await learnApp.inject({
            method: "POST",
            url: `/api/learning/sessions/${sessionId}/activities/${activity.id}/complete`
          });
          expect(done.statusCode, `activity ${activity.id} 完成被拒：${done.body.slice(0, 200)}`).toBe(200);
        }
        const v2StateBeforeCompletion = versionCount > 1
          ? (await readVersions(learnApp, courseId)).find((entry) => entry.blueprintId === "v2")?.generationStatus
          : undefined;
        const completed = await learnApp.inject({
          method: "POST",
          url: `/api/learning/sessions/${sessionId}/complete-version`
        });
        expect(completed.statusCode, `complete-version: ${completed.body.slice(0, 300)}`).toBe(200);
        expect(completed.json().nextBlueprintId).toBe(versionCount > 1 ? "v2" : null);
        // v1 的 Job 数全程不变（学习页零触发）
        expect(await countJobs(courseId, "v1")).toBe(1);
        if (versionCount > 1) {
          // 完成即调度紧邻的 v2（唯一 Job）；不提前生成 v3
          expect(await countJobs(courseId, "v2")).toBe(1);
          expect(await countJobs(courseId, "v3")).toBe(0);
          const scheduled = (await readVersions(learnApp, courseId)).find((entry) => entry.blueprintId === "v2");
          if (v2StateBeforeCompletion === "failed") {
            // 续跑：上一轮真实生成失败留下的 Job 被原样复用（预生成不自动重试），由下方 ensureVersionReady 重试
            expect(scheduled?.generationStatus).toBe("failed");
          } else {
            expect(["queued", "running", "succeeded"]).toContain(scheduled?.generationStatus);
          }
          note(`completion scheduled v2 job ${scheduled?.generationJobId} (${scheduled?.generationStatus})`);
        }
      }

      // --- 终态（首轮与续跑一致）：v1 已完成；v2 的真实生成到终态并留下快照 ---
      expect((await readVersions(learnApp, courseId)).find((entry) => entry.blueprintId === "v1")).toMatchObject({ completed: true });
      if (versionCount > 1) {
        const v2Began = Date.now();
        const v2Snapshot = await ensureVersionReady(learnApp, courseId, "v2");
        note(`v2 snapshot ${v2Snapshot} ready (${Math.round((Date.now() - v2Began) / 1000)}s incl. any resume wait)`);
        expect(await countJobs(courseId, "v2")).toBe(1);
        expect(await countJobs(courseId, "v3")).toBe(0);
      }

      // --- 复习分轨（2026-09-15 切片，真实完成触发）：完成钩子派生复习项 → 到期队列脱敏 → 错题本 ---
      // 复习项 = reviewable 题 ∪ 判错题（各一项），数量由 v1 真实产物决定；新建项即时到期，
      // 故 到期队列长度 = pending。错题本只收判错项：全部答对时为空（404）；AI 判定段在
      // provider 失效实例上留下过 rule 判错记录时有错题（201）。
      const reviewableCount = questions.questions.filter((question) => (question as { reviewable?: boolean }).reviewable === true).length;
      const reviewSummary = await learnApp.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` });
      expect(reviewSummary.statusCode, `review summary: ${reviewSummary.body.slice(0, 300)}`).toBe(200);
      const reviewBody = reviewSummary.json() as { pending: number; due: number; wrongAnswerOpen: number };
      expect(reviewBody.pending, "有 reviewable 题的版本应至少派生一项").toBeGreaterThanOrEqual(reviewableCount > 0 ? 1 : 0);
      expect(reviewBody.pending).toBeGreaterThanOrEqual(reviewBody.wrongAnswerOpen);
      expect(reviewBody.due, "新建复习项即时到期").toBe(reviewBody.pending);
      note(`review after completion: reviewableQuestions=${reviewableCount} pending=${reviewBody.pending} due=${reviewBody.due} wrongAnswerOpen=${reviewBody.wrongAnswerOpen}`);
      const queue = await learnApp.inject({ method: "GET", url: `/api/review/courses/${courseId}/queue` });
      expect(queue.statusCode).toBe(200);
      expect(JSON.stringify(queue.json()), "复习队列不得泄露判定载荷").not.toContain("correctChoiceId");
      expect((queue.json().entries as unknown[]).length).toBe(reviewBody.pending);
      const drill = await learnApp.inject({
        method: "POST",
        url: "/api/review/sessions",
        headers: { "idempotency-key": `real-eager-drill-${RUN_STAMP}`, "Content-Type": "application/json" },
        payload: { courseId, mode: "wrong-answer" }
      });
      expect([201, 404], `wrong-answer drill: ${drill.body.slice(0, 300)}`).toContain(drill.statusCode);
      if (drill.statusCode === 404) expect(drill.json().code).toBe("REVIEW_QUEUE_EMPTY");
      else expect(reviewBody.wrongAnswerOpen).toBeGreaterThan(0);
      note(`wrong-answer drill session: ${drill.statusCode}`);
      await learnApp.close();
    }
  );
});
