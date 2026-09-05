import type { FastifyInstance } from "fastify";
import { AuthoringError } from "../authoring/errors.js";
import { COURSE_ID_RE } from "../syllabus/syllabus-schema.js";
import type { LearningService } from "./learning-service.js";

const ID_CHARSET = COURSE_ID_RE;

function idempotencyKey(headers: Record<string, unknown>): string {
  const raw = headers["idempotency-key"];
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > 255) {
    throw new AuthoringError(400, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key header is required");
  }
  return raw;
}

function pathParam(request: { params: unknown }, name: "sessionId" | "activityId" | "bindingId"): string {
  const value = (request.params as Record<string, string>)[name];
  if (value === undefined || value === "") throw new AuthoringError(404, name === "sessionId" ? "SESSION_NOT_FOUND" : "ACTIVITY_NOT_FOUND");
  return value;
}

function courseBody(request: { body: unknown }): { courseId: string; blueprintId: string } {
  const body = (request.body ?? {}) as { courseId?: unknown; blueprintId?: unknown };
  if (typeof body.courseId !== "string" || !ID_CHARSET.test(body.courseId)) {
    throw new AuthoringError(404, "COURSE_NOT_FOUND");
  }
  if (typeof body.blueprintId !== "string" || !ID_CHARSET.test(body.blueprintId)) {
    throw new AuthoringError(404, "VERSION_NOT_FOUND");
  }
  return { courseId: body.courseId, blueprintId: body.blueprintId };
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
 * 学习端点（spec §14.3）：
 * POST /api/learning/sessions（幂等键；201 新建 / 200 幂等恢复）
 * GET  /api/learning/sessions/:sessionId（学习视图：题目脱敏，无判定载荷）
 * POST …/activities/:activityId/complete
 * POST …/question-bindings/:bindingId/attempts（服务端判定）
 * POST …/complete-version（服务端推导全部达标）
 */
export async function registerLearningRoutes(app: FastifyInstance, service: LearningService): Promise<void> {
  // 当前大纲逐版本状态（大纲页/学习目录「开始/继续/已完成」数据源）
  app.get("/api/courses/:courseId/versions", async (request, reply) => {
    return guard(reply, async () => {
      const courseId = (request.params as Record<string, string>).courseId;
      if (!ID_CHARSET.test(courseId)) throw new AuthoringError(404, "COURSE_NOT_FOUND");
      return service.versionStatuses(courseId);
    });
  });

  app.post("/api/learning/sessions", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId, blueprintId } = courseBody(request);
      const key = idempotencyKey(request.headers);
      const result = await service.startOrResumeSession(courseId, blueprintId, key);
      return reply.code(result.created ? 201 : 200).send(result);
    });
  });

  app.get("/api/learning/sessions/:sessionId", async (request, reply) => {
    return guard(reply, async () => service.getLearningView(pathParam(request, "sessionId")));
  });

  app.post("/api/learning/sessions/:sessionId/activities/:activityId/complete", async (request, reply) => {
    return guard(reply, async () => {
      const sessionId = pathParam(request, "sessionId");
      return service.completeActivity(sessionId, pathParam(request, "activityId"));
    });
  });

  app.post("/api/learning/sessions/:sessionId/question-bindings/:bindingId/attempts", async (request, reply) => {
    return guard(reply, async () => {
      const sessionId = pathParam(request, "sessionId");
      const bindingId = pathParam(request, "bindingId");
      const body = (request.body ?? {}) as { answer?: unknown };
      return service.submitAttempt(sessionId, bindingId, body.answer);
    });
  });

  app.post("/api/learning/sessions/:sessionId/complete-version", async (request, reply) => {
    return guard(reply, async () => service.completeVersion(pathParam(request, "sessionId")));
  });
}
