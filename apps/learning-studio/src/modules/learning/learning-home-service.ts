import type { LearningHomeCourse, LearningHomeDTO } from "../../shared/learning-home-contracts.js";
import type { SyllabusService } from "../syllabus/syllabus-service.js";
import type { ReviewService } from "../review/review-service.js";
import type { LearningService } from "./learning-service.js";
import type { CourseCatalog } from "../../shared/api-contracts.js";

export interface LearningHomeDeps {
  syllabus: Pick<SyllabusService, "listAiCourses">;
  learning: Pick<LearningService, "versionStatuses">;
  review: Pick<ReviewService, "summary">;
  catalog?: Pick<CourseCatalog, "scan">;
}

/** Read-only composition. Individual services own their course locks. */
export class LearningHomeService {
  constructor(private readonly deps: LearningHomeDeps) {}

  async getHome(): Promise<LearningHomeDTO> {
    const [syllabus, catalog] = await Promise.allSettled([
      this.deps.syllabus.listAiCourses(), this.deps.catalog?.scan() ?? Promise.resolve(null)
    ]);
    const rows = syllabus.status === "fulfilled" ? syllabus.value
      .filter(row => row.currentSyllabusRevisionId !== null || row.state === "activated") : [];
    const existing = catalog.status === "fulfilled" ? catalog.value?.courses ?? [] : [];
    const existingTitles = new Map(existing.map(course => [course.id, course.title]));
    const courses = await Promise.all(rows.map(async (row): Promise<LearningHomeCourse> => {
      const [learning, review] = await Promise.allSettled([
        this.deps.learning.versionStatuses(row.courseId), this.deps.review.summary(row.courseId)
      ]);
      const versions = learning.status === "fulfilled" ? learning.value.versions : null;
      const next = versions?.find(version => !version.completed);
      return {
        courseId: row.courseId,
        title: existingTitles.get(row.courseId) ?? row.title,
        progress: versions === null ? null : { completed: versions.filter(version => version.completed).length, total: versions.length },
        nextChapter: next === undefined ? null : {
          blueprintId: next.blueprintId, title: next.title,
          ready: next.generationStatus !== "recovery-required" &&
            (next.runtimeMode === "adaptive-activity" ? next.ready === true : next.hasSnapshot)
        },
        review: review.status === "fulfilled" ? {
          due: review.value.due, wrongAnswerOpen: review.value.wrongAnswerOpen, mastered: review.value.mastered
        } : null
      };
    }));
    const activeIds = new Set(courses.map(course => course.courseId));
    return { generatedAt: new Date().toISOString(), courses,
      ...(syllabus.status === "rejected" ? { coursesUnavailable: true } : {}),
      ...(this.deps.catalog ? { library: {
        courses: existing.filter(course => !activeIds.has(course.id)).map(course => ({ courseId: course.id, title: course.title })),
        unavailable: catalog.status === "rejected"
      } } : {})
    };
  }
}
