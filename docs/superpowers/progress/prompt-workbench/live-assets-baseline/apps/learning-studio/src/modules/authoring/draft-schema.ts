import { z } from "zod";
import type { CourseDraft } from "../../shared/authoring-contracts.js";

/** Spec §3.3 author slug charset — lowercase letters, digits, hyphens. No underscore. */
const COURSE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const CHILD_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function parseCourseId(raw: string): string {
  if (!COURSE_ID_RE.test(raw)) {
    throw new Error(`Invalid course id "${raw}": expected ^[a-z0-9][a-z0-9-]*$`);
  }
  return raw;
}

const childIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(CHILD_ID_RE);

const lessonContentSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("legacy-html"),
    assetId: z.string().min(1),
    file: z.string().regex(/^lessons\/[a-z0-9][a-z0-9-]*\.html$/)
  }),
  z.object({ type: z.literal("structured"), file: z.string().min(1) })
]);

const lessonDraftSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  goal: z.string().optional(),
  content: lessonContentSchema.nullable()
});

const moduleDraftSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  lessons: z.array(lessonDraftSchema)
});

export const courseDraftSchema = z
  .object({
    id: z.string().min(1).max(64).regex(COURSE_ID_RE),
    title: z.string(),
    description: z.string(),
    language: z.string(),
    layoutPreset: z.literal("workbook-two-column"),
    modules: z.array(moduleDraftSchema),
    draftRevision: z.number().int().nonnegative(),
    createdByIdempotency: z.object({ key: z.string(), requestHash: z.string() }),
    baseContentRevisionId: z.string().nullable(),
    expectedPublishedRevisionId: z.string().nullable(),
    updatedAt: z.string()
  })
  .superRefine((draft, ctx) => {
    const lessonIds = new Set<string>();
    for (const module of draft.modules) {
      for (const lesson of module.lessons) {
        if (lessonIds.has(lesson.id)) {
          ctx.addIssue({ code: "custom", message: `Duplicate lesson id "${lesson.id}"` });
        }
        lessonIds.add(lesson.id);
      }
    }
  });

/**
 * Create payload schema — mirrors CreateCourseInput. Lessons carry NO content
 * field: a created course is an unmounted skeleton, and the service validates
 * the create payload with this schema before materializing each lesson with
 * content: null in the CourseDraft it stores.
 */
export const createLessonSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  goal: z.string().optional()
});

export const createModuleSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  lessons: z.array(createLessonSchema)
});

export const createCourseInputSchema = z.object({
  id: z.string().min(1).max(64).regex(COURSE_ID_RE),
  title: z.string(),
  description: z.string(),
  language: z.string(),
  layoutPreset: z.literal("workbook-two-column"),
  modules: z.array(createModuleSchema)
});

export type DraftValidationError = { code: string; message: string };

/**
 * Business validation from spec §5. `filesExist(lessonId)` reports whether the
 * draft package holds a non-empty lesson snapshot. Errors array empty == valid.
 */
export function validateDraft(
  draft: CourseDraft,
  filesExist: (lessonId: string) => boolean
): DraftValidationError[] {
  const errors: DraftValidationError[] = [];
  if (!draft.title.trim()) errors.push({ code: "EMPTY_TITLE", message: "课程标题不能为空" });
  if (draft.modules.length === 0) errors.push({ code: "EMPTY_MODULES", message: "至少需要 1 个模块" });
  const moduleIds = new Set<string>();
  draft.modules.forEach((module, mi) => {
    if (!module.title.trim()) errors.push({ code: "EMPTY_MODULE_TITLE", message: `模块 ${mi + 1} 标题不能为空` });
    if (moduleIds.has(module.id)) errors.push({ code: "DUP_MODULE_ID", message: `模块 ID "${module.id}" 重复` });
    moduleIds.add(module.id);
    if (module.lessons.length === 0) {
      errors.push({ code: "EMPTY_MODULE_LESSONS", message: `模块 "${module.title}" 至少需要 1 个章节` });
    }
    module.lessons.forEach((lesson) => {
      if (!lesson.title.trim()) errors.push({ code: "EMPTY_LESSON_TITLE", message: `章节 "${lesson.id}" 标题不能为空` });
      if (lesson.content === null) {
        errors.push({ code: "NO_CONTENT", message: `章节 "${lesson.id}" 没有可渲染内容` });
      } else if (lesson.content.type === "structured") {
        errors.push({ code: "STRUCTURED_UNSUPPORTED", message: `章节 "${lesson.id}"：结构化内容由后续切片支持` });
      } else if (!filesExist(lesson.id)) {
        errors.push({ code: "MISSING_CONTENT_FILE", message: `章节 "${lesson.id}" 的内容文件不存在或为空` });
      }
    });
  });
  return errors;
}
