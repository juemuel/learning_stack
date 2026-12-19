import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { loadDotEnvFile } from "../../src/server/config.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";

/**
 * MVP 收口（2026-09-15）：真实 AI provider 主链验收。
 *
 * 与 Fake 验收（tests/acceptance/slice-sb.test.ts）的区别：本文件走环境装配的
 * HttpAIGateway（LEARNING_STUDIO_AI_*，含 apps/learning-studio/.env），真实外呼，
 * 验证五件事：
 *   1. Contract 阶段失败 → 503 AI_UNAVAILABLE，零持久化；成功时先 Contract 后大纲。
 *   2. 用户参考资料贯穿激活（rev-N content.json 保留 references）与 Version
 *      生成（快照内容包含参考资料中的标志性方法名）。
 *   3. 同一 runtime 内先后生成 JLPT 课程与非语言课程，后者不被
 *      JLPT/CFA/Python 模板污染（无假名/语法卡/代码块/相关术语）。
 *   4. Version 生成失败（真实 endpoint 返回失败）不产生任何快照目录；
 *      retry（自有幂等键）后成功落盘。
 *   5. 生成 → 学习 → 断点恢复（lastActivityId + 部分进度）→ 完成解锁 v2。
 *
 * 默认跳过；显式开启：
 *   LEARNING_STUDIO_REAL_AI=1 pnpm vitest run tests/manual/real-provider-mainchain.test.ts
 *
 * **断点续跑设计**：runtime 使用仓库内稳定目录 `.learning-studio-real-acceptance/`
 * （已 gitignore）。所有写入端点幂等（generate 同键同体重放免 AI 费用、generation
 * 快照留存直接 200、session 同键返回未结束会话），失败修复后重跑从断点继续，
 * 不重复支付已完成的 AI 调用。各用例对「已存在状态」显式判定。
 */

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RUN_REAL = process.env.LEARNING_STUDIO_REAL_AI === "1";
const STABLE_RUNTIME = join(appRoot, ".real-acceptance-runtime");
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

type App = Awaited<ReturnType<typeof buildServer>>;

/** 环境装配（真实 provider）的服务实例；failEndpoint = 同 host 不存在路径（真实 404）。 */
async function makeRealApp(options: { failEndpoint?: boolean } = {}): Promise<App> {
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

async function generateSyllabus(
  app: App,
  key: string,
  payload: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await app.inject({
    method: "POST",
    url: "/api/authoring/syllabus/generate",
    headers: { "idempotency-key": key },
    payload
  });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

/**
 * 真实 provider 对大纲生成是外呼直通（无内部重试）；代理限流/瞬时故障以 503 透出。
 * 同键同体重放在设计上安全（fail-closed 无持久化、courseId 由键派生、已存在则免
 * 费重放），故仅对 503 做有界重试（退避 15s/30s），其余状态码立即上抛。
 */
async function generateSyllabusResilient(
  app: App,
  key: string,
  payload: Record<string, unknown>
): Promise<{ status: number; body: Record<string, unknown> }> {
  let last = await generateSyllabus(app, key, payload);
  for (let attempt = 1; attempt <= 2 && last.status === 503; attempt += 1) {
    console.warn(`[real-acceptance] generate 503 (${JSON.stringify(last.body).slice(0, 200)}) — retry ${attempt}/2 after ${attempt * 15}s`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 15_000));
    last = await generateSyllabus(app, key, payload);
  }
  return last;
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

/** 跨用例共享状态（vitest 同文件按序执行；稳定 runtime 下重跑可从任意断点续）。 */
const ctx: {
  courseJlpt?: string;
  courseCoffee?: string;
  coffeeRevisionId?: string;
  coffeeSnapshotId?: string;
} = {};

describe.skipIf(!RUN_REAL)("真实 provider 主链验收（MVP 收口 2026-09-15）", () => {
  it("requires a configured real provider", { timeout: 10_000 }, () => {
    expect(process.env.LEARNING_STUDIO_AI_BASE_URL, "LEARNING_STUDIO_AI_BASE_URL 未配置（.env 缺失？）").toBeTruthy();
    expect(process.env.LEARNING_STUDIO_AI_MODEL).toBeTruthy();
  });

  it(
    "两阶段大纲：Contract 失败 fail-closed；成功时 Contract→大纲，双课程生成且互不污染",
    { timeout: 600_000 },
    async () => {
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
    async () => {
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
      if (overviewBody.current === null) {
        const activated = await app.inject({
          method: "POST",
          url: `/api/authoring/courses/${ctx.courseCoffee}/syllabus/activate`,
          headers: { "idempotency-key": "real-activate" },
          payload: {
            expectedCurrentSyllabusRevisionId: overviewBody.expectedCurrentSyllabusRevisionId,
            expectedDraftRevision: overviewBody.draft?.draftRevision ?? 0
          }
        });
        expect(activated.statusCode, `activate: ${JSON.stringify(activated.json()).slice(0, 300)}`).toBe(200);
        overviewBody.current = activated.json().overview.current;
      }
      ctx.coffeeRevisionId = overviewBody.current.syllabusRevisionId;
      expect(overviewBody.current.content.references?.[0]?.content ?? "").toContain(GROUNDING_TOKEN);
      await app.close();

      const blueprintDir = join(STABLE_RUNTIME, "versions", ctx.courseCoffee!, ctx.coffeeRevisionId!, "v1");
      const committedSnapshots = async (): Promise<string[]> =>
        (await readdir(blueprintDir).catch(() => [])).filter((entry) => entry.startsWith("snap-"));

      // --- 失败注入：仅在 v1 尚无快照时执行（重跑续跑时跳过，保持断点语义） ---
      if ((await committedSnapshots()).length === 0) {
        const badApp = await makeRealApp({ failEndpoint: true });
        const startBad = await badApp.inject({
          method: "POST",
          url: `/api/courses/${ctx.courseCoffee}/versions/v1/generation`,
          headers: { "idempotency-key": "real-gen-bad" }
        });
        expect(startBad.statusCode).toBe(202);
        const failedJob = await pollJob(badApp, ctx.courseCoffee!, startBad.json().jobId as string, 60_000);
        expect(failedJob.status).toBe("failed");
        const attempts = failedJob.attempts as Array<{ errorCode?: string }>;
        expect(attempts.at(-1)?.errorCode).toBeTruthy();
        expect(await committedSnapshots(), "失败的生成不得留下任何快照").toEqual([]);
        await badApp.close();

        // --- retry（自有幂等键）→ 轮询 Job 到终态（成功才可能有快照；失败带 errorCode 报告）---
        const retryApp = await makeRealApp();
        const retried = await retryApp.inject({
          method: "POST",
          url: `/api/courses/${ctx.courseCoffee}/generation-jobs/${startBad.json().jobId}/retry`,
          headers: { "idempotency-key": `real-gen-retry-${RUN_STAMP}` }
        });
        expect(retried.statusCode, `retry: ${JSON.stringify(retried.json()).slice(0, 300)}`).toBe(200);
        const jobId = (retried.json().jobId as string) ?? (startBad.json().jobId as string);
        const terminal = await pollJob(retryApp, ctx.courseCoffee!, jobId, 540_000);
        expect(terminal.status, `retry job 终态: ${JSON.stringify(terminal).slice(0, 500)}`).toBe("succeeded");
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
    { timeout: 600_000 },
    async () => {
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
      }

      // --- 终态断言（首轮与续跑一致）---
      const versions = (await app.inject({ method: "GET", url: `/api/courses/${ctx.courseCoffee}/versions` })).json()
        .versions as Array<{ blueprintId: string; hasSnapshot: boolean; completed: boolean }>;
      expect(versions.find((entry) => entry.blueprintId === "v1")).toMatchObject({ completed: true });
      expect(versions.find((entry) => entry.blueprintId === "v2")).toMatchObject({ hasSnapshot: false, completed: false });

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
    "复习分轨（可选场景）：完成版本 → 复习项派生 → 到期队列脱敏 → 错题本会话可用",
    { timeout: 300_000 },
    async () => {
      expect(ctx.courseCoffee, "依赖用例 3（v1 已完成 → 复习项已派生）").toBeTruthy();
      const app = await makeRealApp();

      // Version 完成钩子已派生复习项（断点续跑安全：同自然键幂等，重复完成不新增）
      const summary = await app.inject({ method: "GET", url: `/api/review/courses/${ctx.courseCoffee}/summary` });
      expect(summary.statusCode, `review summary: ${String(summary.body).slice(0, 300)}`).toBe(200);
      const summaryBody = summary.json() as { pending: number; due: number; wrongAnswerOpen: number };
      expect(summaryBody.pending, "完成的版本应派生 ≥1 个复习项（reviewable 题）").toBeGreaterThan(0);

      // 到期队列（新建项初始即可复习）：脱敏无答案泄漏
      const queue = await app.inject({ method: "GET", url: `/api/review/courses/${ctx.courseCoffee}/queue` });
      expect(queue.statusCode).toBe(200);
      expect(JSON.stringify(queue.json()), "复习队列不得泄露判定载荷").not.toContain("correctChoiceId");
      expect((queue.json().entries as unknown[]).length).toBeGreaterThan(0);

      // 会话可创建（到期复习）；错题本在有错题时可用，无错题时 404 REVIEW_QUEUE_EMPTY 同为合法终态
      const drill = await app.inject({
        method: "POST",
        url: "/api/review/sessions",
        headers: { "idempotency-key": `real-review-drill-${RUN_STAMP}`, "Content-Type": "application/json" },
        payload: { courseId: ctx.courseCoffee, mode: "wrong-answer" }
      });
      expect([201, 404]).toContain(drill.statusCode);
      await app.close();
    }
  );
});
