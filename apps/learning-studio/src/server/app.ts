import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { registerCatalogRoutes } from "../modules/catalog/catalog-routes.js";
import { registerLegacyRoutes } from "../modules/legacy/legacy-routes.js";
import type { CourseCatalog } from "../shared/api-contracts.js";

export interface BuildServerOptions {
  catalog: CourseCatalog;
  logger?: boolean;
  /**
   * Root of the built web app (dist/web). When present and containing an
   * index.html, the server serves the SPA: existing static assets are served
   * directly and every other non-API GET falls back to index.html so deep
   * links work. API 404s always stay JSON and never fall through to React.
   */
  webRoot?: string;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  app.get("/api/health", async () => ({ status: "ok" as const }));
  await registerCatalogRoutes(app, { catalog: options.catalog });
  await registerLegacyRoutes(app, { catalog: options.catalog });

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
