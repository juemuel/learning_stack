import type { FastifyInstance } from "fastify";
import { AuthoringError } from "../authoring/errors.js";
import {
  activateBodySchema,
  fineTuneBodySchema,
  generateOutlineBodySchema
} from "./syllabus-schema.js";
import type { SyllabusService } from "./syllabus-service.js";

/**
 * courseId 必须符合 slug 字符集（^[a-z0-9][a-z0-9-]*$）。在触碰任何
 * join/read 前拦截（与 authoring-routes / published-learning-routes 同款，
 * 防止路径穿越直达文件系统）。
 */
const ID_CHARSET = /^[a-z0-9][a-z0-9-]*$/;

function idempotencyKey(headers: Record<string, unknown>): string {
  const raw = headers["idempotency-key"];
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > 255) {
    throw new AuthoringError(400, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key header is required");
  }
  return raw;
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

/** slug 字符集外 → 客户端 404（COURSE_NOT_FOUND），与服务端未知课程同一 code。 */
function courseParam(request: { params: unknown }): string {
  const { courseId } = request.params as { courseId: string };
  if (!ID_CHARSET.test(courseId)) throw new AuthoringError(404, "COURSE_NOT_FOUND");
  return courseId;
}

export async function registerSyllabusRoutes(app: FastifyInstance, service: SyllabusService): Promise<void> {
  app.post("/api/authoring/syllabus/generate", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = generateOutlineBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 userBrief（1–4000 字）");
      const result = await service.generateOutline(
        { userBrief: parsed.data.userBrief, references: parsed.data.references },
        idempotencyKey(request.headers)
      );
      return reply.code(201).send(result);
    });
  });

  app.get("/api/authoring/syllabus/courses", async () => ({ courses: await service.listAiCourses() }));

  app.get("/api/authoring/courses/:courseId/syllabus", async (request, reply) => {
    return guard(reply, async () => service.getOverview(courseParam(request)));
  });

  // 微调（spec §14.3：Idempotency-Key 必带——同键同体重放、同键异体 409，服务层凭 draft.lastRequest 判定）
  app.put("/api/authoring/courses/:courseId/syllabus", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = fineTuneBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 feedback 与 expectedDraftRevision");
      const { feedback, expectedDraftRevision } = parsed.data;
      return service.fineTune(courseParam(request), { feedback, expectedDraftRevision }, idempotencyKey(request.headers));
    });
  });

  app.post("/api/authoring/courses/:courseId/syllabus/activate", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = activateBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 expectedCurrentSyllabusRevisionId 与 expectedDraftRevision");
      const { expectedCurrentSyllabusRevisionId, expectedDraftRevision } = parsed.data;
      return service.activate(
        courseParam(request),
        { expectedCurrentSyllabusRevisionId, expectedDraftRevision },
        idempotencyKey(request.headers)
      );
    });
  });
}
