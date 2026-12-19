import type { FastifyInstance } from "fastify";
import { AuthoringError } from "../authoring/errors.js";
import { COURSE_ID_RE } from "../syllabus/syllabus-schema.js";
import type { ReviewService } from "./review-service.js";
import type { ReviewSessionRecord } from "./review-schema.js";

const ID_CHARSET = COURSE_ID_RE;

function idempotencyKey(headers: Record<string, unknown>): string {
  const raw = headers["idempotency-key"];
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > 255) {
    throw new AuthoringError(400, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key header is required");
  }
  return raw;
}

function pathParam(request: { params: unknown }, name: "reviewSessionId" | "itemId"): string {
  const value = (request.params as Record<string, string>)[name];
  if (value === undefined || value === "") {
    throw new AuthoringError(404, name === "reviewSessionId" ? "REVIEW_SESSION_NOT_FOUND" : "REVIEW_ITEM_NOT_FOUND");
  }
  return value;
}

function requireCourseId(value: unknown): string {
  if (typeof value !== "string" || !ID_CHARSET.test(value)) throw new AuthoringError(404, "COURSE_NOT_FOUND");
  return value;
}

async function guard(reply: { code: (code: number) => { send: (body: unknown) => unknown } }, fn: () => Promise<unknown>) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AuthoringError) {
      return reply.code(error.status).send({ code: error.code, message: error.message });
    }
    throw error;
  }
}

/**
 * 复习端点（spec §6 API 表）：
 * GET  /api/review/courses/:courseId/summary           计数摘要（课程页入口状态）
 * GET  /api/review/courses/:courseId/queue              到期 items（脱敏题目视图）
 * POST /api/review/sessions                             创建会话（Idempotency-Key；201/200 同学习会话语义）
 * GET  /api/review/sessions/:reviewSessionId            会话视图（items + 脱敏题目，无正确答案）
 * POST /api/review/sessions/:id/items/:itemId/attempts  提交答案（服务端判题 + 调度推进）
 * GET  /api/courses/:courseId/mastery                   按 Version 聚合的掌握分布（独立端点，裁定 §10.3）
 */
export async function registerReviewRoutes(app: FastifyInstance, service: ReviewService): Promise<void> {
  app.get("/api/review/courses/:courseId/summary", async (request, reply) => {
    return guard(reply, async () => service.summary(requireCourseId((request.params as Record<string, string>).courseId)));
  });

  app.get("/api/review/courses/:courseId/queue", async (request, reply) => {
    return guard(reply, async () => {
      const entries = await service.queue(requireCourseId((request.params as Record<string, string>).courseId));
      return { entries };
    });
  });

  app.get("/api/review/courses/:courseId/mistakes", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    return guard(reply, async () => service.mistakes(requireCourseId((request.params as Record<string, string>).courseId)));
  });

  app.post("/api/review/sessions", async (request, reply) => {
    return guard(reply, async () => {
      const body = (request.body ?? {}) as { courseId?: unknown; mode?: unknown };
      const courseId = requireCourseId(body.courseId);
      if (body.mode !== "review" && body.mode !== "wrong-answer") {
        throw new AuthoringError(400, "INVALID_REVIEW_MODE", "mode 必须是 review 或 wrong-answer");
      }
      const mode = body.mode as ReviewSessionRecord["mode"];
      const key = idempotencyKey(request.headers);
      const result = await service.startOrResumeSession(courseId, mode, key);
      return reply.code(result.created ? 201 : 200).send(result);
    });
  });

  app.get("/api/review/sessions/:reviewSessionId", async (request, reply) => {
    return guard(reply, async () => service.getSessionView(pathParam(request, "reviewSessionId")));
  });

  app.post("/api/review/sessions/:reviewSessionId/items/:itemId/attempts", async (request, reply) => {
    return guard(reply, async () => {
      const reviewSessionId = pathParam(request, "reviewSessionId");
      const itemId = pathParam(request, "itemId");
      const body = (request.body ?? {}) as { answer?: unknown; selfAssessment?: unknown };
      const selfAssessment = body.selfAssessment === "pass" || body.selfAssessment === "gap-found" ? body.selfAssessment : null;
      return service.submitAttempt(reviewSessionId, itemId, body.answer, selfAssessment);
    });
  });

  app.get("/api/courses/:courseId/mastery", async (request, reply) => {
    return guard(reply, async () => service.mastery(requireCourseId((request.params as Record<string, string>).courseId)));
  });
}
