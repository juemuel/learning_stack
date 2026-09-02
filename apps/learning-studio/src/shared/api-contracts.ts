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
  | "INVALID_DRAFT";
