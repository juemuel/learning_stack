import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { registerCatalogRoutes } from "../modules/catalog/catalog-routes.js";
import { registerLegacyRoutes } from "../modules/legacy/legacy-routes.js";
import { CourseRegistry } from "../modules/registry/course-registry.js";
import { registerPublishedLearningRoutes } from "../modules/registry/published-learning-routes.js";
import { PublishedStore } from "../modules/authoring/published-store.js";
import type { CourseCatalog } from "../shared/api-contracts.js";

export interface BuildServerOptions {
  catalog: CourseCatalog;
  /** When set, enables authoring + published-learning routes over this runtime tree. */
  runtimeRoot?: string;
  logger?: boolean;
  webRoot?: string;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  app.get("/api/health", async () => ({ status: "ok" as const }));

  const registry = options.runtimeRoot ? new CourseRegistry(options.catalog, options.runtimeRoot) : undefined;
  await registerCatalogRoutes(app, { catalog: options.catalog, registry });
  await registerLegacyRoutes(app, { catalog: options.catalog });

  if (options.runtimeRoot) {
    const published = new PublishedStore(join(options.runtimeRoot, "published"));
    await registerPublishedLearningRoutes(app, { published });
  }

  if (options.webRoot) {
    const indexHtml = join(options.webRoot, "index.html");
    if (existsSync(indexHtml)) {
      const shell = readFileSync(indexHtml, "utf8");
      await app.register(fastifyStatic, { root: options.webRoot });
      app.setNotFoundHandler((request, reply) => {
        const url = request.raw.url ?? "/";
        if (url.startsWith("/api/")) {
          return reply.code(404).type("application/json").send({ code: "NOT_FOUND" });
        }
        if (request.method !== "GET" && request.method !== "HEAD") {
          return reply.code(404).type("application/json").send({ code: "NOT_FOUND" });
        }
        return reply.type("text/html").send(shell);
      });
    }
  }

  return app;
}
