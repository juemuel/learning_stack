import type { FastifyInstance } from "fastify";
import { SANDBOX_CSP } from "../../shared/sandbox.js";
import type { AuthoringService } from "./authoring-service.js";
import { AuthoringError } from "./errors.js";

/**
 * Course / lesson / asset ids are produced by the authoring pipeline and never
 * need anything beyond lowercase alphanumerics plus hyphens. Enforcing the
 * charset up front (before any service join/read) keeps encoded traversal from
 * ever reaching the filesystem (mirrors published-learning-routes.ts).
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

/** A missing/null/non-object body is a client error, never a server fault. */
function expectBody(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new AuthoringError(400, "INVALID_DRAFT", "request body is required");
  }
  return body as Record<string, unknown>;
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Returns the field's value when present; throws 400 when present but mistyped. */
function requiredField<T>(body: Record<string, unknown>, key: string, check: (value: unknown) => value is T, message: string): T {
  const value = body[key];
  if (!check(value)) throw new AuthoringError(400, "INVALID_DRAFT", message);
  return value;
}

/** Optional string field: undefined is allowed, but a non-string value is a 400. */
function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new AuthoringError(400, "INVALID_DRAFT", `${key} must be a string`);
  return value;
}

export async function registerAuthoringRoutes(app: FastifyInstance, service: AuthoringService): Promise<void> {
  app.post("/api/authoring/courses", async (request, reply) => {
    return guard(reply, async () => {
      // The create DTO is schema-validated end-to-end inside the service
      // (createCourseInputSchema → 400 INVALID_DRAFT), so no body pre-check here.
      const draft = await service.createCourse(request.body as never, idempotencyKey(request.headers));
      return reply.code(201).send(draft);
    });
  });

  app.get("/api/authoring/courses", async () => ({ courses: await service.summarize() }));

  app.get("/api/authoring/courses/:courseId/draft", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      const draft = await service.getDraft(courseId);
      // Concurrency token: computed from current.json, never written back on read.
      const pointer = await service.readPointer(courseId);
      return { draft: { ...draft, expectedPublishedRevisionId: pointer.revisionId } };
    });
  });

  app.put("/api/authoring/courses/:courseId/draft", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      const body = expectBody(request.body);
      const draftRevision = requiredField(body, "draftRevision", isNumber, "draftRevision must be a number");
      const modules = body["modules"];
      if (modules !== undefined && modules !== null) {
        if (!Array.isArray(modules)) {
          throw new AuthoringError(400, "INVALID_DRAFT", "modules must be an array");
        }
        return service.saveDraftStructure(courseId, draftRevision, modules as never);
      }
      const title = optionalString(body, "title") ?? "";
      const description = optionalString(body, "description") ?? "";
      return service.saveDraft(courseId, draftRevision, { title, description });
    });
  });

  app.post("/api/authoring/courses/:courseId/draft/mount", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      const body = expectBody(request.body);
      const lessonId = requiredField(body, "lessonId", isString, "lessonId must be a string");
      if (!ID_CHARSET.test(lessonId)) return reply.code(404).send({ code: "LESSON_NOT_FOUND" });
      const assetId = requiredField(body, "assetId", isString, "assetId must be a string");
      const draftRevision = requiredField(body, "draftRevision", isNumber, "draftRevision must be a number");
      return service.mountContent(courseId, lessonId, assetId, draftRevision);
    });
  });

  app.delete("/api/authoring/courses/:courseId/draft/lessons/:lessonId/content", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId, lessonId } = request.params as { courseId: string; lessonId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      if (!ID_CHARSET.test(lessonId)) return reply.code(404).send({ code: "LESSON_NOT_FOUND" });
      const body = request.body as { draftRevision: number } | undefined;
      return service.unmountContent(courseId, lessonId, body?.draftRevision ?? 0);
    });
  });

  app.post("/api/authoring/courses/:courseId/draft/rebase", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      const body = expectBody(request.body);
      const draftRevision = requiredField(body, "draftRevision", isNumber, "draftRevision must be a number");
      return service.rebase(courseId, draftRevision);
    });
  });

  app.post("/api/authoring/courses/:courseId/validate", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      return service.validateDraft(courseId);
    });
  });

  app.get("/api/authoring/courses/:courseId/preview/:lessonId", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId, lessonId } = request.params as { courseId: string; lessonId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      if (!ID_CHARSET.test(lessonId)) return reply.code(404).send({ code: "LESSON_NOT_FOUND" });
      const meta = await service.previewLessonMeta(courseId, lessonId);
      if (meta === null) return reply.code(404).send({ code: "LESSON_NOT_FOUND" });
      return meta;
    });
  });

  app.get("/api/authoring/courses/:courseId/draft/assets/:assetId", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId, assetId } = request.params as { courseId: string; assetId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      if (!ID_CHARSET.test(assetId)) return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
      const html = await service.readDraftLessonFile(courseId, assetId);
      if (html === null) return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
      return reply
        .code(200)
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", SANDBOX_CSP)
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer")
        .header("Cache-Control", "no-store")
        .send(html);
    });
  });

  app.post("/api/authoring/courses/:courseId/publish", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      const body = expectBody(request.body);
      const draftRevision = requiredField(body, "draftRevision", isNumber, "draftRevision must be a number");
      const expectedPublishedRevisionId = requiredField(body, "expectedPublishedRevisionId", (value): value is string | null => value === null || typeof value === "string", "expectedPublishedRevisionId must be a string or null");
      return service.publish(courseId, { draftRevision, expectedPublishedRevisionId }, idempotencyKey(request.headers));
    });
  });

  app.post("/api/authoring/courses/:courseId/rollback", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      const body = expectBody(request.body);
      const fromRevisionId = requiredField(body, "fromRevisionId", isString, "fromRevisionId must be a string");
      return service.rollback(courseId, { fromRevisionId }, idempotencyKey(request.headers));
    });
  });

  app.get("/api/authoring/courses/:courseId/revisions", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "DRAFT_NOT_FOUND" });
      const [revisions, pointer] = await Promise.all([
        service.listPublishedRevisions(courseId),
        service.readPointer(courseId)
      ]);
      return { revisions, current: pointer.revisionId };
    });
  });

  app.post("/api/authoring/integrity", async () => ({ result: await service.runIntegrity() }));

  app.post("/api/authoring/export", async (request, reply) => {
    return guard(reply, async () => {
      const body = expectBody(request.body);
      const courseId = requiredField(body, "courseId", isString, "courseId must be a string");
      const revisionId = requiredField(body, "revisionId", isString, "revisionId must be a string");
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "REVISION_NOT_FOUND" });
      // A revision that is not listed cannot exist: never let exportCourse's
      // filesystem copy surface an ENOENT 500 (nor copy outside the tree).
      const revisions = await service.listPublishedRevisions(courseId);
      if (!revisions.some((rev) => rev.revisionId === revisionId)) {
        return reply.code(404).send({ code: "REVISION_NOT_FOUND" });
      }
      return service.exportCourse(courseId, revisionId);
    });
  });
}
