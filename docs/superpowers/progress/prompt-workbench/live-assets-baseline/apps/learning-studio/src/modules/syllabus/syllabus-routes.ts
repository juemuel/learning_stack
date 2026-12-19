import type { FastifyInstance } from "fastify";
import { AuthoringError } from "../authoring/errors.js";
import {
  activateBodySchema,
  approveContractBodySchema,
  fineTuneBodySchema,
  generateContractBodySchema,
  generateOutlineBodySchema,
  outlineFromContractBodySchema,
  reviseContractBodySchema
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
  // ---- 自主课程设计（spec 2026-09-21 §7.3）：seed → draft → revise → approve → outline ----

  app.post("/api/authoring/contract/generate", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = generateContractBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_SEED", "请求体需含 seed（1–4000 字）");
      const result = await service.generateContract(
        { seed: parsed.data.seed, references: parsed.data.references },
        idempotencyKey(request.headers)
      );
      return reply.code(201).send(result);
    });
  });

  app.get("/api/authoring/courses/:courseId/contract", async (request, reply) => {
    return guard(reply, async () => service.getContract(courseParam(request)));
  });

  app.put("/api/authoring/courses/:courseId/contract", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = reviseContractBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_SEED", "请求体需含 feedback 与 expectedDraftRevision");
      const result = await service.reviseContract(courseParam(request), parsed.data, idempotencyKey(request.headers));
      return reply.send(result);
    });
  });

  app.post("/api/authoring/courses/:courseId/contract/approve", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = approveContractBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_SEED", "请求体需含 expectedDraftRevision");
      const result = await service.approveContract(courseParam(request), parsed.data, idempotencyKey(request.headers));
      return reply.send(result);
    });
  });

  /** 正式大纲生成：只消费已批准 Contract（spec §7.4）；未 approve → 409 CONTRACT_NOT_APPROVED。 */
  app.post("/api/authoring/courses/:courseId/syllabus/generate", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = outlineFromContractBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 contractRevisionId");
      const result = await service.generateOutlineFromContract(
        courseParam(request),
        parsed.data.contractRevisionId,
        idempotencyKey(request.headers)
      );
      return reply.code(201).send(result);
    });
  });

  // ---- 旧兼容 shim（spec §13.5）：userBrief 别名；provisional 大纲 + 未批准 Contract Draft ----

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
      const { expectedCurrentSyllabusRevisionId, expectedDraftRevision, runtimeMode } = parsed.data;
      return service.activate(
        courseParam(request),
        { expectedCurrentSyllabusRevisionId, expectedDraftRevision, runtimeMode },
        idempotencyKey(request.headers)
      );
    });
  });
}
