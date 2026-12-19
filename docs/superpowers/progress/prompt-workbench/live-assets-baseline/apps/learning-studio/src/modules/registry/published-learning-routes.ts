import type { FastifyInstance } from "fastify";
import { readFile, realpath } from "node:fs/promises";
import { join, sep } from "node:path";
import type { PublishedLessonMeta } from "../../shared/api-contracts.js";
import { SANDBOX_CSP } from "../../shared/sandbox.js";
import type { PublishedStore } from "../authoring/published-store.js";

/**
 * Published course / revision / lesson / asset ids are produced by the authoring
 * pipeline and never need anything beyond lowercase alphanumerics plus hyphens.
 * Enforcing the charset up front (before any join/readManifest) keeps encoded
 * traversal (`%2e%2e%2f...`) from ever reaching the filesystem.
 */
const ID_CHARSET = /^[a-z0-9][a-z0-9-]*$/;

export async function registerPublishedLearningRoutes(app: FastifyInstance, options: { published: PublishedStore }): Promise<void> {
  const { published } = options;

  app.get<{ Params: { courseId: string; revisionId: string; lessonId: string } }>(
    "/api/courses/:courseId/revisions/:revisionId/lessons/:lessonId",
    async (request, reply) => {
      const { courseId, revisionId, lessonId } = request.params;
      if (!ID_CHARSET.test(courseId)) return reply.code(404).send({ code: "REVISION_NOT_FOUND" });
      const manifest = await published.readManifest(courseId, revisionId);
      if (manifest === null) return reply.code(404).send({ code: "REVISION_NOT_FOUND" });
      const lesson = (manifest.course?.modules?.flatMap((module) => module.lessons ?? []) ?? []).find(
        (entry) => entry.id === lessonId
      );
      if (!lesson) return reply.code(404).send({ code: "LESSON_NOT_FOUND" });
      const meta: PublishedLessonMeta = {
        id: lesson.id,
        title: lesson.title,
        goal: lesson.goal,
        renderer: lesson.content?.type ?? "legacy-html",
        contentRef: { assetId: lessonId }
      };
      return meta;
    }
  );

  app.get<{ Params: { courseId: string; revisionId: string; assetId: string } }>(
    "/api/content/courses/:courseId/revisions/:revisionId/assets/:assetId",
    async (request, reply) => {
      const { courseId, revisionId, assetId } = request.params;
      // Malformed id = the asset cannot exist; reject before any readManifest/join.
      if (!ID_CHARSET.test(courseId) || !ID_CHARSET.test(assetId)) {
        return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
      }
      const manifest = await published.readManifest(courseId, revisionId);
      if (manifest === null) return reply.code(404).send({ code: "REVISION_NOT_FOUND" });

      // Defense in depth: resolve the real path of the revision dir and the asset
      // and require the asset to live inside the revision (mirrors integrity.ts).
      const revDir = join(published.publishedRoot, courseId, revisionId);
      const revReal = await realpath(revDir).catch(() => null);
      const fileReal = await realpath(join(revDir, "lessons", `${assetId}.html`)).catch(() => null);
      if (
        fileReal === null ||
        revReal === null ||
        (fileReal !== revReal && !fileReal.startsWith(revReal + sep))
      ) {
        return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
      }

      let html: string;
      try {
        html = await readFile(fileReal, "utf8");
      } catch {
        return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
      }
      return reply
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
