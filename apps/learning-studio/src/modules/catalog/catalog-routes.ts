import type { FastifyInstance } from "fastify";
import type { CatalogSnapshot, CourseCatalog } from "../../shared/api-contracts.js";

export interface CatalogRouteOptions {
  catalog: CourseCatalog;
}

/**
 * Read-only catalog API for Slice 1. One snapshot is cached in memory after each
 * scan; POST /api/authoring/imports refreshes it and is explicitly a dry-run —
 * importing never writes to the course files under data/.
 */
export async function registerCatalogRoutes(
  app: FastifyInstance,
  options: CatalogRouteOptions
): Promise<void> {
  let snapshot: CatalogSnapshot | null = null;

  const ensureSnapshot = async (): Promise<CatalogSnapshot> => {
    snapshot ??= await options.catalog.scan();
    return snapshot;
  };

  app.get("/api/courses", async () => {
    const current = await ensureSnapshot();
    return { courses: current.courses, scannedAt: current.scannedAt };
  });

  app.get<{ Params: { courseId: string } }>("/api/courses/:courseId", async (request, reply) => {
    const current = await ensureSnapshot();
    const course = current.courses.find((entry) => entry.id === request.params.courseId) ?? null;
    if (course === null) {
      return await reply.code(404).send({ code: "COURSE_NOT_FOUND" });
    }
    return {
      course,
      warnings: current.warnings.filter((warning) => warning.courseId === course.id)
    };
  });

  app.post("/api/authoring/imports", async () => {
    const refreshed = await options.catalog.scan();
    snapshot = refreshed;
    return { dryRun: true as const, courses: refreshed.courses, warnings: refreshed.warnings };
  });
}
