import type { FastifyInstance } from "fastify";
import type { CourseCatalog } from "../../shared/api-contracts.js";
import { LegacyAssetService } from "./legacy-asset-service.js";

export interface LegacyRouteOptions {
  catalog: CourseCatalog;
}

const SANDBOX_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";

/**
 * Read-only legacy HTML viewer endpoint. Responses are hard-sandboxed: no scripts,
 * no forms, no same-origin access, no top navigation — legacy pages are previewed
 * as static content only and can never write learning progress.
 */
export async function registerLegacyRoutes(
  app: FastifyInstance,
  options: LegacyRouteOptions
): Promise<void> {
  const service = new LegacyAssetService(options.catalog);

  app.get<{ Params: { courseId: string; assetId: string } }>(
    "/api/courses/:courseId/legacy/:assetId",
    async (request, reply) => {
      let html: string | null;
      try {
        html = await service.readHtml(request.params.courseId, request.params.assetId);
      } catch {
        // e.g. the file disappeared after discovery; never leak filesystem details.
        return await reply.code(404).send({ code: "LEGACY_ASSET_NOT_FOUND" });
      }
      if (html === null) {
        return await reply.code(404).send({ code: "LEGACY_ASSET_NOT_FOUND" });
      }

      return await reply
        .code(200)
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", SANDBOX_CSP)
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer")
        .header("Cache-Control", "no-store")
        .send(html);
    }
  );
}
