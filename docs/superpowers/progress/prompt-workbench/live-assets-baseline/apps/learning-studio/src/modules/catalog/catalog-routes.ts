import type { FastifyInstance } from "fastify";
import type { CatalogSnapshot, CourseCatalog } from "../../shared/api-contracts.js";
import type { CourseRegistry } from "../registry/course-registry.js";

export interface CatalogRouteOptions {
  catalog: CourseCatalog;
  registry?: CourseRegistry;
}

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
    if (options.registry) {
      return { courses: await options.registry.list(), scannedAt: new Date().toISOString() };
    }
    const current = await ensureSnapshot();
    return { courses: current.courses, scannedAt: current.scannedAt };
  });

  app.get<{ Params: { courseId: string } }>("/api/courses/:courseId", async (request, reply) => {
    const current = await ensureSnapshot();
    if (options.registry) {
      const course = await options.registry.get(request.params.courseId);
      if (course === null) return reply.code(404).send({ code: "COURSE_NOT_FOUND" });
      const warnings = course.source === "legacy"
        ? current.warnings.filter((warning) => warning.courseId === course.id)
        : [];
      return { course, warnings };
    }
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
