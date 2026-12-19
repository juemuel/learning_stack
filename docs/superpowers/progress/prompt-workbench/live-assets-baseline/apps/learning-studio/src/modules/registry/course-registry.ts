import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  CourseCatalog,
  LearningCourseSummary,
  LegacyLearningCourseSummary
} from "../../shared/api-contracts.js";
import { PublishedStore } from "../authoring/published-store.js";

/**
 * Merges legacy courses (from the read-only catalog) and published courses
 * (from .learning-studio/published) into the learning API's unified list.
 */
export class CourseRegistry {
  private readonly published: PublishedStore;

  constructor(
    private readonly catalog: CourseCatalog,
    runtimeRoot: string
  ) {
    this.published = new PublishedStore(join(runtimeRoot, "published"));
  }

  async list(): Promise<LearningCourseSummary[]> {
    const snapshot = await this.catalog.scan();
    const legacy: LegacyLearningCourseSummary[] = snapshot.courses.map((course) => ({ ...course, source: "legacy" }));
    const published: LearningCourseSummary[] = [];

    for (const courseId of await this.listPublishedIds()) {
      const pointer = await this.published.readPointer(courseId);
      if (!pointer.revisionId) continue;
      const manifest = await this.published.readManifest(courseId, pointer.revisionId);
      if (!manifest) continue;
      // Corrupt-but-parseable manifests (e.g. missing `course`) must not crash
      // the whole list; skip such courses so one broken package never hides
      // every published course.
      const course = manifest.course;
      if (!course || !Array.isArray(course.modules)) continue;
      published.push({
        source: "published",
        id: courseId,
        title: course.title,
        status: "not-started",
        publishedRevisionId: pointer.revisionId,
        publishedAt: manifest.publishedAt,
        language: course.language,
        layoutPreset: course.layoutPreset,
        modules: course.modules.map((module) => ({
          id: module.id,
          title: module.title,
          lessons: module.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title }))
        }))
      });
    }

    return [...legacy, ...published].sort((a, b) => a.id.localeCompare(b.id));
  }

  async get(courseId: string): Promise<LearningCourseSummary | null> {
    const all = await this.list();
    return all.find((course) => course.id === courseId) ?? null;
  }

  private async listPublishedIds(): Promise<string[]> {
    const entries = await readdir(this.published.publishedRoot, { withFileTypes: true }).catch(() => []);
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  }
}
