import type { FastifyInstance } from "fastify";
import { AuthoringError } from "../authoring/errors.js";
import { tutorRequestSchema, tutorSourceIdSchema } from "../../shared/tutor-contracts.js";
import type { TutorService } from "./tutor-service.js";

export async function registerTutorRoutes(app: FastifyInstance, service: TutorService): Promise<void> {
  const path = "/api/learning/sessions/:sessionId/activities/:activityId/tutor";
  app.get("/api/learning/tutor/status", async (_, reply) => { reply.header("Cache-Control", "no-store"); return { activeRequests: service.activeCount }; });
  app.addHook("onClose", async () => { service.close(); });
  for (const method of ["GET", "POST"] as const) app.route({ method, url: path, handler: async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    try {
      const { sessionId, activityId } = request.params as Record<string, string>;
      if (method === "GET") {
        const parsed = tutorSourceIdSchema.safeParse((request.query as Record<string, unknown>).sourceId);
        if (!parsed.success) throw new AuthoringError(400, "INVALID_TUTOR_REQUEST");
        return await service.get(sessionId!, activityId!, parsed.data);
      }
      const parsed = tutorRequestSchema.safeParse(request.body);
      const key = request.headers["idempotency-key"];
      if (!parsed.success || typeof key !== "string") throw new AuthoringError(400, "INVALID_TUTOR_REQUEST");
      const result = await service.submit(sessionId!, activityId!, parsed.data, key);
      return reply.code(result.turns.some(turn => turn.status === "pending") ? 202 : 200).send(result);
    } catch (error) {
      if (error instanceof AuthoringError) return reply.code(error.status).send({ code: error.code, message: error.message });
      throw error;
    }
  } });
}
