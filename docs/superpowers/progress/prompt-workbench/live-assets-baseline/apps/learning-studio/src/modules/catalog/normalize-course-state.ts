import { z } from "zod";
import type { ImportWarning, LearningStatus } from "../../shared/api-contracts.js";
import type { NormalizedCourseStateResult } from "./model.js";

/**
 * Legacy course files describe progress with historical status strings.
 * They are mapped onto the canonical LearningStatus lifecycle from the design spec
 * (not-started -> in-progress -> reviewing -> mastered, with needs-review as the relearn exit).
 * "completed" and "version-completed" intentionally land in "reviewing": a finished version
 * still needs closed-book recall before it counts as mastered.
 */
const LEGACY_STATUS_MAP: Record<string, LearningStatus> = {
  planned: "not-started",
  current: "in-progress",
  teaching: "in-progress",
  "waiting-confirmation": "in-progress",
  completed: "reviewing",
  "version-completed": "reviewing",
  reviewing: "reviewing",
  "needs-review": "needs-review",
  mastered: "mastered",
  // Canonical statuses pass through unchanged.
  "not-started": "not-started",
  "in-progress": "in-progress"
};

const versionSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().optional(),
    status: z.string().optional(),
    state: z.string().optional(),
    learnHtml: z.string().nullable().optional(),
    summaryHtml: z.string().nullable().optional()
  })
  .passthrough();

const courseStateSchema = z
  .object({
    course: z.string().optional(),
    state: z.string().optional(),
    status: z.string().optional(),
    currentVersion: z.string().nullable().optional(),
    versions: z.array(versionSchema).optional()
  })
  .passthrough();

interface StatusContext {
  courseId: string;
  sourcePath: string;
  /** Where the raw value came from, used to make the warning message actionable. */
  origin: string;
}

function normalizeStatus(
  raw: string | undefined,
  context: StatusContext
): { status: LearningStatus; warning: ImportWarning | null } {
  if (raw === undefined) {
    return { status: "not-started", warning: null };
  }
  const mapped = LEGACY_STATUS_MAP[raw];
  if (mapped !== undefined) {
    return { status: mapped, warning: null };
  }
  return {
    status: "not-started",
    warning: {
      code: "UNKNOWN_STATUS",
      courseId: context.courseId,
      path: context.sourcePath,
      message: `Unknown ${context.origin} status "${raw}" in course-state.json; normalized to "not-started".`
    }
  };
}

function invalidStateFile(courseId: string, sourcePath: string): NormalizedCourseStateResult {
  return {
    state: null,
    warnings: [
      {
        code: "INVALID_STATE_FILE",
        courseId,
        path: sourcePath,
        message: "course-state.json does not match the expected legacy course state shape."
      }
    ]
  };
}

export function normalizeCourseState(
  input: unknown,
  sourcePath: string,
  courseId: string
): NormalizedCourseStateResult {
  const parsed = courseStateSchema.safeParse(input);
  if (!parsed.success) {
    return invalidStateFile(courseId, sourcePath);
  }

  const warnings: ImportWarning[] = [];

  const courseStatus = normalizeStatus(parsed.data.state ?? parsed.data.status, {
    courseId,
    sourcePath,
    origin: "course"
  });
  if (courseStatus.warning) warnings.push(courseStatus.warning);

  const versions = (parsed.data.versions ?? []).map((version) => {
    const versionStatus = normalizeStatus(version.status ?? version.state, {
      courseId,
      sourcePath,
      origin: `version ${version.id}`
    });
    if (versionStatus.warning) warnings.push(versionStatus.warning);

    return {
      id: version.id,
      title: version.title?.trim() ? version.title : version.id,
      status: versionStatus.status,
      learnHtml: version.learnHtml ?? undefined,
      summaryHtml: version.summaryHtml ?? undefined
    };
  });

  return {
    state: {
      title: parsed.data.course?.trim() ? parsed.data.course : courseId,
      status: courseStatus.status,
      currentVersion: parsed.data.currentVersion ?? null,
      versions
    },
    warnings
  };
}
