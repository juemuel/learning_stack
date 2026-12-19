import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import { FakeVersionGenerator, type VersionGenerationStrategy, type VersionGenerationContext, type GeneratedVersionPayload } from "../../src/modules/generation/version-generator.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(
    tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }))
  );
});

async function makeTempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

/** 与 review-routes.test 同款：追加两道可复习单选（Fake 契约默认只产 1 道 reviewable 题）。 */
class ExtraQuestionsFake implements VersionGenerationStrategy {
  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    const payload = await new FakeVersionGenerator().generate(context);
    const id = context.blueprint.id;
    for (const extra of [1, 2]) {
      payload.questions.questions.push({
        id: `${id}-q-extra${extra}`,
        type: "single-choice",
        prompt: `追加复习题 ${extra}：「${context.blueprint.title}」的范围边界是？`,
        feedback: { correct: "正确。", incorrect: "范围以课程介绍为准。" },
        knowledgePointIds: [`${id}-scope`],
        reviewable: true,
        choices: [
          { id: "c-a", text: context.blueprint.scope },
          { id: "c-b", text: "课程之外的主题" }
        ],
        correctChoiceId: "c-a"
      });
    }
    const practice = payload.content.activities.find((activity) => activity.completionRule.type === "required-questions-correct");
    if (practice !== undefined) {
      let order = practice.questionBindings.length;
      for (const extra of [1, 2]) {
        practice.questionBindings.push({
          bindingId: `${practice.id}-bind-extra${extra}`,
          questionId: `${id}-q-extra${extra}`,
          placement: "activity-end",
          required: false,
          order
        });
        order += 1;
      }
    }
    return payload;
  }
}

async function makeApp(runtimeRoot: string, dataRoot: string) {
  return buildServer({
    catalog: new FileCourseCatalog(dataRoot),
    runtimeRoot,
    outlineGenerator: new FakeOutlineGenerator(),
    contractGenerator: new FakeContractGenerator(),
    versionGenerator: new ExtraQuestionsFake()
  });
}

/** 生成 Job 等待：截止时间制（全量套件并发负载下 2s 固定预算会偶发耗尽 → 响亮报错而非静默带 undefined 继续）。 */
async function waitForGeneration(app: Awaited<ReturnType<typeof makeApp>>, courseId: string, jobId: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const poll = await app.inject({ method: "GET", url: `/api/courses/${courseId}/generation-jobs/${jobId}` });
    const status = poll.json().status as string;
    if (status === "succeeded") return;
    if (status === "failed" || status === "recovery-required") {
      throw new Error(`generation ended as ${status}: ${String(poll.body).slice(0, 300)}`);
    }
    if (Date.now() > deadline) throw new Error(`generation poll timeout (${timeoutMs}ms): ${String(poll.body).slice(0, 300)}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** 契约链种子 + 生成 v1 + 完成主线（wrongFirst 决定错题）。返回 courseId。 */
async function seedCourseAndCompleteV1(app: Awaited<ReturnType<typeof makeApp>>, tag: string, wrongFirst: boolean): Promise<string> {
  const seeded = await app.inject({
    method: "POST",
    url: "/api/authoring/contract/generate",
    headers: { "idempotency-key": `sd-ck-${tag}` },
    payload: { seed: "我想学日语五十音和自我介绍" }
  });
  const courseId = seeded.json().courseId as string;
  const approved = await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/contract/approve`,
    headers: { "idempotency-key": `sd-ca-${tag}` },
    payload: { expectedDraftRevision: 0 }
  });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/generate`,
    headers: { "idempotency-key": `sd-gk-${tag}` },
    payload: { contractRevisionId: approved.json().contractRevisionId }
  });
  const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/activate`,
    headers: { "idempotency-key": `sd-ak-${tag}` },
    payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
  });

  const start = await app.inject({
    method: "POST",
    url: `/api/courses/${courseId}/versions/v1/generation`,
    headers: { "idempotency-key": `sd-gen-${tag}` }
  });
  const jobId = start.json().jobId as string;
  await waitForGeneration(app, courseId, jobId);

  const created = await app.inject({
    method: "POST",
    url: "/api/learning/sessions",
    headers: { "idempotency-key": `sd-sess-${tag}` },
    payload: { courseId, blueprintId: "v1" }
  });
  const sessionId = created.json().session.sessionId as string;
  const view = await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` });
  for (const activity of view.json().activities) {
    if (activity.completionRule.type === "required-questions-correct") {
      for (const binding of activity.questionBindings.filter((entry: { required: boolean }) => entry.required)) {
        if (wrongFirst) {
          await app.inject({
            method: "POST",
            url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
            payload: { answer: "c-b" }
          });
        }
        await app.inject({
          method: "POST",
          url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
          payload: { answer: "c-a" }
        });
      }
    }
    await app.inject({ method: "POST", url: `/api/learning/sessions/${sessionId}/activities/${activity.id}/complete` });
  }
  await app.inject({ method: "POST", url: `/api/learning/sessions/${sessionId}/complete-version` });
  return courseId;
}

describe("S-D 端到端验收（spec §9）", () => {
  it("验收 1–4：完成含错题的 v1 → 复习项生成 → 到期队列 → 复习会话判对×3 → mastered → 错题重练判错 → needs-review", async () => {
    const dataRoot = await makeTempDir("slice-sd-data-");
    const runtimeRoot = await makeTempDir("slice-sd-runtime-");
    const app = await makeApp(runtimeRoot, dataRoot);
    const courseId = await seedCourseAndCompleteV1(app, "main", true);

    // 验收 1：错题 + reviewable 题生成 ReviewItem（3 项：1 错题 + 2 reviewable）
    const summary0 = await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` });
    expect(summary0.json()).toMatchObject({ pending: 3, due: 3, mastered: 0, needsReview: 0, wrongAnswerOpen: 1 });
    const queue0 = await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/queue` });
    expect(queue0.json().entries).toHaveLength(3);
    // 验收 3 前置：脱敏无答案泄漏
    expect(JSON.stringify(queue0.json())).not.toContain("correctChoiceId");
    expect(JSON.stringify(queue0.json())).not.toContain('"accepted"');

    // 验收 4（前半）：复习会话判对——先判错一次（q-extra1）→ needs-review，再把同一题判对 3 次 → mastered
    const start = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "sd-review-1", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    expect(start.statusCode).toBe(201);
    const session = start.json().session as { reviewSessionId: string; items: Array<{ itemId: string; questionId: string }> };

    const submit = (itemId: string, answer: string) =>
      app.inject({
        method: "POST",
        url: `/api/review/sessions/${session.reviewSessionId}/items/${itemId}/attempts`,
        payload: { answer }
      });

    // 判错 q-extra1 → gap-found（错题重练路径建立）
    const wrong = await submit(
      session.items.find((entry) => entry.questionId === "v1-q-extra1")!.itemId,
      "c-b"
    );
    expect(wrong.json().result).toBe("gap-found");
    // 其余判对 → 自动闭合
    for (const entry of session.items.filter((item) => item.questionId !== "v1-q-extra1")) {
      const done = await submit(entry.itemId, "c-a");
      expect(done.json().result).toBe("pass");
    }
    const closed = await app.inject({ method: "GET", url: `/api/review/sessions/${session.reviewSessionId}` });
    expect(closed.json().session.endedAt).not.toBeNull();

    // 错题重练（不受到期约束）判对至 mastered（第一轮 review 会话已判对 1 次，共需 3 次；裁定 §5）
    for (let round = 0; round < 3; round++) {
      const drill = await app.inject({
        method: "POST",
        url: "/api/review/sessions",
        headers: { "idempotency-key": `sd-drill-${round}`, "Content-Type": "application/json" },
        payload: { courseId, mode: "wrong-answer" }
      });
      if (drill.statusCode === 404) break; // 已 mastered → 错题本候选空（404 REVIEW_QUEUE_EMPTY）
      expect(drill.statusCode).toBe(201);
      for (const entry of drill.json().session.items as Array<{ itemId: string }>) {
        const ok = await app.inject({
          method: "POST",
          url: `/api/review/sessions/${drill.json().session.reviewSessionId}/items/${entry.itemId}/attempts`,
          payload: { answer: "c-a" }
        });
        expect(ok.json().result).toBe("pass");
      }
    }

    // 验收 2/4：q-1 判对累计 3 次 → mastered；q-extra1 判错一次 → needs-review；q-extra2 判对 1 次 → pending（+3 天不再到期）
    const mastery = await app.inject({ method: "GET", url: `/api/courses/${courseId}/mastery` });
    expect(mastery.json().versions[0]).toEqual({ blueprintId: "v1", total: 3, mastered: 1, pending: 1, needsReview: 1 });

    // 到期复习再判错 → needs-review 保持（passStreak 清零；mastered 回落由 scheduler.test 注入时钟覆盖）
    const drillFail = await app.inject({
      method: "POST",
      url: "/api/review/sessions",
      headers: { "idempotency-key": "sd-drill-fail", "Content-Type": "application/json" },
      payload: { courseId, mode: "review" }
    });
    if (drillFail.statusCode === 201) {
      for (const entry of drillFail.json().session.items as Array<{ itemId: string }>) {
        await app.inject({
          method: "POST",
          url: `/api/review/sessions/${drillFail.json().session.reviewSessionId}/items/${entry.itemId}/attempts`,
          payload: { answer: "c-b" }
        });
      }
    }
    const summaryEnd = await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` });
    expect(summaryEnd.json()).toMatchObject({ mastered: 1, needsReview: 1, pending: 1, wrongAnswerOpen: 0 });
    await app.close();
  }, 20000);

  it("验收 5 主线解耦：存在未完成复习项时，主线下一 Version 照常生成/学习", async () => {
    const dataRoot = await makeTempDir("slice-sd-dec-data-");
    const runtimeRoot = await makeTempDir("slice-sd-dec-runtime-");
    const app = await makeApp(runtimeRoot, dataRoot);
    const courseId = await seedCourseAndCompleteV1(app, "dec", true);
    // 复习项 3 项、全部未处理（pending）
    expect((await app.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` })).json().pending).toBe(3);

    // 主线不受影响：v2 照常生成 → 学习 → 完成（下一版本解锁不受复习阻塞）
    const start = await app.inject({
      method: "POST",
      url: `/api/courses/${courseId}/versions/v2/generation`,
      headers: { "idempotency-key": "sd-dec-gen-v2" }
    });
    const jobId = start.json().jobId as string;
    await waitForGeneration(app, courseId, jobId);
    const created = await app.inject({
      method: "POST",
      url: "/api/learning/sessions",
      headers: { "idempotency-key": "sd-dec-sess-v2" },
      payload: { courseId, blueprintId: "v2" }
    });
    expect(created.statusCode).toBe(201);
    const sessionId = created.json().session.sessionId as string;
    const view = await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` });
    for (const activity of view.json().activities) {
      if (activity.completionRule.type === "required-questions-correct") {
        for (const binding of activity.questionBindings.filter((entry: { required: boolean }) => entry.required)) {
          await app.inject({
            method: "POST",
            url: `/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`,
            payload: { answer: "c-a" }
          });
        }
      }
      await app.inject({ method: "POST", url: `/api/learning/sessions/${sessionId}/activities/${activity.id}/complete` });
    }
    const completed = await app.inject({ method: "POST", url: `/api/learning/sessions/${sessionId}/complete-version` });
    expect(completed.statusCode).toBe(200); // 复习不阻塞主线推进
    await app.close();
  }, 20000);

  it("验收 6 恢复：注入部分失败 → 标记留存 → 冷启动补齐、标记删除、无重复；重启后复习可用", async () => {
    // 用真实 buildServer 全链 + 磁盘层故障注入：直接删 item 文件模拟「部分项未持久化」
    const dataRoot = await makeTempDir("slice-sd-rec-data-");
    const runtimeRoot = await makeTempDir("slice-sd-rec-runtime-");
    const app = await makeApp(runtimeRoot, dataRoot);
    const courseId = await seedCourseAndCompleteV1(app, "rec", true);
    await app.close();

    // 制造残局：3 项中删除 2 个 item 文件 + 放回 rebuild 标记（等价于「部分写盘失败」）
    const itemsDir = join(runtimeRoot, "review", courseId, "items");
    const files = (await readdir(itemsDir)).filter((name) => name.endsWith(".json")).sort();
    expect(files).toHaveLength(3);
    for (const name of files.slice(1)) {
      await rm(join(itemsDir, name));
    }
    const snapshotId = JSON.parse(await readFile(join(itemsDir, files[0]), "utf8")).sourceSnapshotId as string;
    const versionsCourseDir = join(runtimeRoot, "versions", courseId);
    const syllabusRevisionId = (await readdir(versionsCourseDir)).filter((name) => name.startsWith("syl-"))[0];
    const markerDir = join(runtimeRoot, "review", "rebuild", courseId);
    await (await import("node:fs/promises")).mkdir(markerDir, { recursive: true });
    await (await import("node:fs/promises")).writeFile(
      join(markerDir, `${snapshotId}.json`),
      JSON.stringify({ courseId, snapshotId, syllabusRevisionId, blueprintId: "v1", requestedAt: new Date().toISOString() })
    );

    // 冷启动：启动恢复补齐缺失 2 项、删标记、无重复
    const restarted = await makeApp(runtimeRoot, dataRoot);
    const summary = await restarted.inject({ method: "GET", url: `/api/review/courses/${courseId}/summary` });
    expect(summary.json().pending).toBe(3); // 全部补齐
    expect(await readdir(itemsDir)).toHaveLength(3);
    expect(existsSync(join(markerDir, `${snapshotId}.json`))).toBe(false); // 标记删除

    // 重启后复习链路可用（到期队列非空）
    const queue = await restarted.inject({ method: "GET", url: `/api/review/courses/${courseId}/queue` });
    expect(queue.json().entries).toHaveLength(3);
    await restarted.close();
  }, 20000);
});
