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

interface App {
  app: Awaited<ReturnType<typeof buildServer>>;
  courseId: string;
  close: () => Promise<void>;
}

async function makeApp(): Promise<App> {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "learn-routes-"));
  tempRoots.push(runtimeRoot);
  const app = await buildServer({
    catalog: createFakeCatalog(),
    runtimeRoot,
    outlineGenerator: new FakeOutlineGenerator(),
    contractGenerator: new FakeContractGenerator(),
    versionGenerator: new FakeVersionGenerator()
  });
  const seeded = await app.inject({
    method: "POST",
    url: "/api/authoring/contract/generate",
    headers: { "idempotency-key": "seed-ck" },
    payload: { seed: "我想学日语五十音和自我介绍" }
  });
  const courseId = seeded.json().courseId as string;
  const approved = await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/contract/approve`,
    headers: { "idempotency-key": "seed-ca" },
    payload: { expectedDraftRevision: 0 }
  });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/generate`,
    headers: { "idempotency-key": "seed-gk" },
    payload: { contractRevisionId: approved.json().contractRevisionId }
  });
  const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
  await app.inject({
    method: "POST",
    url: `/api/authoring/courses/${courseId}/syllabus/activate`,
    headers: { "idempotency-key": "seed-ak" },
    payload: { expectedCurrentSyllabusRevisionId: overview.json().expectedCurrentSyllabusRevisionId, expectedDraftRevision: 0 }
  });
  return { app, courseId, close: () => app.close() };
}

async function generateV1(app: App["app"], courseId: string): Promise<void> {
  const res = await app.inject({ method: "POST", url: `/api/courses/${courseId}/versions/v1/generation`, headers: { "idempotency-key": `gen-${courseId}` } });
  const { jobId } = res.json();
  for (let i = 0; i < 200; i++) {
    const poll = await app.inject({ method: "GET", url: `/api/courses/${courseId}/generation-jobs/${jobId}` });
    if (poll.json().status === "succeeded") return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("generation did not succeed in time");
}

describe("learning routes（SB-10）", () => {
  it("全链：建会话（201）→ 学习视图（无答案载荷）→ 答题判定 → completeActivity → completeVersion（解锁 v2）", async () => {
    const { app, courseId, close } = await makeApp();
    await generateV1(app, courseId);

    const created = await app.inject({
      method: "POST",
      url: "/api/learning/sessions",
      headers: { "idempotency-key": "ls-1" },
      payload: { courseId, blueprintId: "v1" }
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().created).toBe(true);
    const sessionId = created.json().session.sessionId as string;
    expect(sessionId).toMatch(/^sess-[0-9a-f]{16}$/);

    // 幂等：同键重放 → 200 created:false 同会话
    const replay = await app.inject({
      method: "POST",
      url: "/api/learning/sessions",
      headers: { "idempotency-key": "ls-1" },
      payload: { courseId, blueprintId: "v1" }
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().created).toBe(false);
    expect(replay.json().session.sessionId).toBe(sessionId);

    // 学习视图：不含答案载荷
    const view = await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` });
    expect(view.statusCode).toBe(200);
    const viewBody = view.json();
    const haystack = JSON.stringify(viewBody);
    expect(haystack).not.toContain("correctChoiceId");
    expect(haystack).not.toContain('"accepted"');
    expect(viewBody.activities.length).toBeGreaterThan(0);

    // 找到题目型 Activity 的第一个必做 binding，先错后对
    const practice = viewBody.activities.find((a: { completionRule: { type: string } }) => a.completionRule.type === "required-questions-correct");
    const required = practice.questionBindings.filter((b: { required: boolean }) => b.required);
    const questionOf = (bid: string) => viewBody.questions.find((q: { id: string }) => q.id === viewBody.activities.flatMap((a: { questionBindings: Array<{ bindingId: string; questionId: string }> }) => a.questionBindings).find((b: { bindingId: string }) => b.bindingId === bid)?.questionId);

    const wrong = await app.inject({
      method: "POST",
      url: `/api/learning/sessions/${sessionId}/question-bindings/${required[0].bindingId}/attempts`,
      payload: { answer: "c-b" }
    });
    expect(wrong.statusCode).toBe(200);
    expect(wrong.json().result).toBe("incorrect");
    expect(wrong.json().feedback).not.toBe("");

    const right = await app.inject({
      method: "POST",
      url: `/api/learning/sessions/${sessionId}/question-bindings/${required[0].bindingId}/attempts`,
      payload: { answer: "c-a" }
    });
    expect(right.json().result).toBe("correct");

    // 契约声明的单个规则形态 → required 全对即达成（重放同键正确答案再次确认）
    const second = await app.inject({
      method: "POST",
      url: `/api/learning/sessions/${sessionId}/question-bindings/${required[0].bindingId}/attempts`,
      payload: { answer: "c-a" }
    });
    expect(second.json().result).toBe("correct");
    expect(second.json().activityCompleted).toBe(true);

    // content-read 直接完成；题目型此时已达标可显式完成
    for (const activity of viewBody.activities) {
      const done = await app.inject({
        method: "POST",
        url: `/api/learning/sessions/${sessionId}/activities/${activity.id}/complete`
      });
      expect(done.statusCode).toBe(200);
    }

    // 未知的会话/绑定 → 404（会话仍开启时验证归属校验）
    const noSession = await app.inject({ method: "GET", url: "/api/learning/sessions/sess-0000000000000000" });
    expect(noSession.statusCode).toBe(404);
    const noBinding = await app.inject({
      method: "POST",
      url: `/api/learning/sessions/${sessionId}/question-bindings/nope-binding/attempts`,
      payload: { answer: "x" }
    });
    expect(noBinding.statusCode).toBe(404);

    const completed = await app.inject({ method: "POST", url: `/api/learning/sessions/${sessionId}/complete-version` });
    expect(completed.statusCode).toBe(200);
    expect(completed.json()).toMatchObject({ completed: true, nextBlueprintId: "v2" });
    await close();
  });

  it("跳过最早未完成 → 409 SESSION_CONFLICT；未生成 → 404 VERSION_NOT_FOUND；缺 key → 400", async () => {
    const { app, courseId, close } = await makeApp();
    // v1 未生成 → 404
    const missing = await app.inject({
      method: "POST",
      url: "/api/learning/sessions",
      headers: { "idempotency-key": "ls-missing" },
      payload: { courseId, blueprintId: "v1" }
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("VERSION_NOT_FOUND");

    // 生成 v1 与 v2，完成 v1 后最早未完成 = v2 → 请求 v1 已完成 VERSION_LOCKED；
    // 此处直接验证：v2 已生成但 v1 未完成 → SESSION_CONFLICT
    await generateV1(app, courseId);
    const v2 = await app.inject({ method: "POST", url: `/api/courses/${courseId}/versions/v2/generation`, headers: { "idempotency-key": "gen-v2" } });
    const v2job = v2.json().jobId;
    for (let i = 0; i < 200; i++) {
      const poll = await app.inject({ method: "GET", url: `/api/courses/${courseId}/generation-jobs/${v2job}` });
      if (poll.json().status === "succeeded") break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const skipped = await app.inject({
      method: "POST",
      url: "/api/learning/sessions",
      headers: { "idempotency-key": "ls-skip" },
      payload: { courseId, blueprintId: "v2" }
    });
    expect(skipped.statusCode).toBe(409);
    expect(skipped.json().code).toBe("SESSION_CONFLICT");

    const noKey = await app.inject({ method: "POST", url: "/api/learning/sessions", payload: { courseId, blueprintId: "v1" } });
    expect(noKey.statusCode).toBe(400);
    await close();
  });
});
