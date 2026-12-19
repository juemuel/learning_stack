import type { FastifyInstance } from "fastify";
import type { LearningHomeService } from "./learning-home-service.js";

export async function registerLearningHomeRoutes(app: FastifyInstance, service: LearningHomeService): Promise<void> {
  app.get("/api/learning/home", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return service.getHome();
  });
}
