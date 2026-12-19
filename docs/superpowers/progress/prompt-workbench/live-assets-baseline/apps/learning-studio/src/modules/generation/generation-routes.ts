import type { FastifyInstance } from "fastify";
import { AuthoringError } from "../authoring/errors.js";
import { COURSE_ID_RE } from "../syllabus/syllabus-schema.js";
import type { GenerationService } from "./generation-service.js";

/** courseId/blueprintId 必须符合 slug 字符集（与 syllabus 路由同款；join 前拦截路径穿越）。 */
const ID_CHARSET = COURSE_ID_RE;

function idempotencyKey(headers: Record<string, unknown>): string {
  const raw = headers["idempotency-key"];
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > 255) {
    throw new AuthoringError(400, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key header is required");
  }
  return raw;
}

function pathParam(request: { params: unknown }, name: "courseId" | "blueprintId" | "jobId"): string {
  const value = (request.params as Record<string, string>)[name];
  if (name !== "jobId" && !ID_CHARSET.test(value)) {
    throw new AuthoringError(404, name === "courseId" ? "COURSE_NOT_FOUND" : "VERSION_NOT_FOUND");
  }
  if (name === "jobId" && !/^job-[0-9a-f]{16}$/.test(value)) {
    throw new AuthoringError(404, "JOB_NOT_FOUND");
  }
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
 * Version 生成端点（spec §14.3；设计包 B.1）：
 * POST …/versions/:blueprintId/generation → 202 {jobId,status}（快照已留存 → 200 {snapshotId,status:"succeeded"}）
 * GET …/generation-jobs/:jobId → Job 状态
 * POST …/generation-jobs/:jobId/retry → 恢复原 Job（retry 自有 Idempotency-Key）
 */
export async function registerGenerationRoutes(app: FastifyInstance, service: GenerationService): Promise<void> {
  app.post("/api/courses/:courseId/versions/:blueprintId/generation", async (request, reply) => {
    return guard(reply, async () => {
      const courseId = pathParam(request, "courseId");
      const blueprintId = pathParam(request, "blueprintId");
      const key = idempotencyKey(request.headers);
      const result = await service.trigger(courseId, blueprintId, key);
      if (result.outcome === "existing") {
        return reply.code(200).send({ snapshotId: result.snapshotId, status: "succeeded" });
      }
      return reply.code(202).send({ jobId: result.job.jobId, status: result.job.status });
    });
  });

  app.get("/api/courses/:courseId/generation-jobs/:jobId", async (request, reply) => {
    return guard(reply, async () => {
      const courseId = pathParam(request, "courseId");
      void courseId; // 路径一致性由 jobId 全局唯一保证；courseId 参与 REST 形状
      const job = await service.status(pathParam(request, "jobId"));
      return {
        jobId: job.jobId,
        courseId: job.courseId,
        syllabusRevisionId: job.syllabusRevisionId,
        blueprintId: job.blueprintId,
        status: job.status,
        attempts: job.attempts,
        snapshotId: job.snapshotId
      };
    });
  });

  app.post("/api/courses/:courseId/generation-jobs/:jobId/retry", async (request, reply) => {
    return guard(reply, async () => {
      pathParam(request, "courseId");
      const jobId = pathParam(request, "jobId");
      const key = idempotencyKey(request.headers);
      const job = await service.retry(jobId, key);
      return {
        jobId: job.jobId,
        status: job.status,
        attempts: job.attempts,
        snapshotId: job.snapshotId
      };
    });
  });
}
