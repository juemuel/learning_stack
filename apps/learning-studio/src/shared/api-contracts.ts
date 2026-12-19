import { z } from "zod";
import { activitySnapshotIdSchema } from "./adaptive-contracts.js";
import type { LearningSessionRecord } from "./learning-contracts.js";
export const adaptiveAttemptBodySchema = z.object({ answer: z.union([z.string().max(4000), z.array(z.string().max(128)).max(10)]), activitySnapshotId: activitySnapshotIdSchema }).strict();
export const adaptiveCompleteActivityBodySchema = z.object({ activitySnapshotId: activitySnapshotIdSchema }).strict();
export type LearningStartResult =
  | { runtimeMode: "version-snapshot"; created: boolean; session: LearningSessionRecord }
  | { runtimeMode: "adaptive-activity"; created: boolean; session: { sessionId: string; runId: string; runtimeMode: "adaptive-activity" } };
export type LearningStatus =
  | "not-started"
  | "in-progress"
  | "reviewing"
  | "needs-review"
  | "mastered";

export interface LegacyAssetSummary {
  id: string;
  kind: "progress" | "lesson" | "summary";
  label: string;
  versionId?: string;
}

export interface CourseVersionSummary {
  id: string;
  title: string;
  status: LearningStatus;
  legacyAssets: LegacyAssetSummary[];
}

export interface CourseSummary {
  id: string;
  title: string;
  sourcePath: string;
  status: LearningStatus;
  currentVersion: string | null;
  legacyAssets: LegacyAssetSummary[];
  versions: CourseVersionSummary[];
  warningCount: number;
}

export interface ImportWarning {
  code: "UNKNOWN_STATUS" | "INVALID_STATE_FILE" | "MISSING_LEGACY_FILE";
  courseId: string;
  path: string;
  message: string;
}

export interface CatalogSnapshot {
  courses: CourseSummary[];
  warnings: ImportWarning[];
  scannedAt: string;
}

export interface CourseCatalog {
  scan(): Promise<CatalogSnapshot>;
  getCourse(courseId: string): Promise<CourseSummary | null>;
  getLegacyAsset(courseId: string, assetId: string): Promise<ResolvedLegacyAsset | null>;
}

export interface ResolvedLegacyAsset {
  id: string;
  courseId: string;
  absolutePath: string;
  contentType: "text/html; charset=utf-8";
}

export type AuthoringErrorCode =
  | "COURSE_ID_TAKEN"
  | "DRAFT_NOT_FOUND"
  | "DRAFT_STALE"
  | "PUBLISHED_CHANGED"
  | "BASELINE_CHANGED"
  | "IDEMPOTENCY_KEY_REUSED"
  | "ASSET_NOT_FOUND"
  | "LESSON_NOT_FOUND"
  | "REVISION_NOT_FOUND"
  | "INVALID_DRAFT"
  | "COURSE_NOT_FOUND"
  | "SYLLABUS_CHANGED"
  | "SYLLABUS_LOCKED"
  | "AI_UNAVAILABLE"
  // S-B：Version 生成与学习（HTTP 语义见设计包 B.7）
  | "VERSION_NOT_FOUND"
  | "GENERATION_IN_PROGRESS"
  | "JOB_NOT_FOUND"
  | "SCHEMA_FAILED"
  | "QUALITY_GATE_FAILED"
  | "ID_CONFLICT"
  | "RECOVERY_REQUIRED"
  | "RUNTIME_MODE_CONFLICT"
  | "INVALID_ANSWER"
  | "CONTENT_SOURCE_MISMATCH"
  | "SESSION_CONFLICT"
  | "SESSION_NOT_FOUND"
  | "BINDING_NOT_FOUND"
  | "ACTIVITY_NOT_FOUND"
  | "VERSION_INCOMPLETE"
  | "VERSION_LOCKED"
  // 自主课程设计（spec 2026-09-21 §8：错误与不确定性）
  | "INVALID_SEED"
  | "CONTRACT_GATE_FAILED"
  | "CONTRACT_NOT_FOUND"
  | "CONTRACT_DRAFT_NOT_FOUND"
  | "CONTRACT_DRAFT_STALE"
  | "CONTRACT_NOT_APPROVED"
  // S-D 复习分轨（spec 2026-09-15 §6）
  | "REVIEW_QUEUE_EMPTY"
  | "REVIEW_SESSION_NOT_FOUND"
  | "REVIEW_ITEM_NOT_FOUND"
  | "INVALID_REVIEW_MODE"
  | "INVALID_TUTOR_REQUEST"
  | "TUTOR_BUSY"
  | "TUTOR_LIMIT";

/** Legacy entries reuse the full Slice 1 CourseSummary shape, tagged with source. */
export type LegacyLearningCourseSummary = CourseSummary & { source: "legacy" };

export interface PublishedLearningCourseSummary {
  source: "published";
  id: string;
  title: string;
  status: LearningStatus; // always "not-started" in Slice 4
  publishedRevisionId: string;
  publishedAt: string;
  language: string;
  layoutPreset: string;
  modules: Array<{ id: string; title: string; lessons: Array<{ id: string; title: string }> }>;
}

export type LearningCourseSummary = LegacyLearningCourseSummary | PublishedLearningCourseSummary;

export interface PublishedLessonMeta {
  id: string;
  title: string;
  goal?: string;
  renderer: "legacy-html" | "structured";
  contentRef: { assetId: string };
}

export interface AuthoringCourseSummary {
  id: string;
  title: string;
  kind: "legacy" | "authored";
  legacy?: { importWarningCount: number };
  draft?: { draftRevision: number; updatedAt: string };
  published?: { revisionId: string; publishedAt: string };
  hasUnpublishedChanges: boolean;
}

export interface IntegrityCourseResult {
  courseId: string;
  ok: boolean;
  warnings: string[];
  errors: string[];
}

export interface IntegrityResult {
  courses: IntegrityCourseResult[];
}
import type { Activity } from './version-contracts.js';
import type { VersionBlueprint } from './syllabus-contracts.js';
import type { LearningEvidenceSummary } from './learning-evidence-contracts.js';

/** Completed history excludes grading rules, original answers and private learner evidence. */
export interface CompletedVersionDetails {
  courseId: string;
  syllabusRevisionId: string;
  blueprint: VersionBlueprint;
  completedAt: string | null;
  source: 'adaptive-activity' | 'version-snapshot' | 'legacy-html' | 'metadata-only';
  activities: Array<Pick<Activity, 'id' | 'title' | 'purpose' | 'contentBlocks'>>;
  summary: string | null;
  legacyAssets: LegacyAssetSummary[];
  learningEvidence?: LearningEvidenceSummary | null;
}
