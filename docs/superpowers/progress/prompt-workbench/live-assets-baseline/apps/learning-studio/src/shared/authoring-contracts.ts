export type LayoutPreset = "workbook-two-column";

export type LessonContent =
  | { type: "legacy-html"; assetId: string; file: `lessons/${string}.html` }
  | { type: "structured"; file: `lessons/${string}.json` };

export interface LessonDraft {
  id: string;
  title: string;
  goal?: string;
  /** Always present on a stored draft; null means the lesson is not yet mounted. */
  content: LessonContent | null;
}

export interface ModuleDraft {
  id: string;
  title: string;
  lessons: LessonDraft[];
}

export interface CourseDraft {
  id: string;
  title: string;
  description: string;
  language: string;
  layoutPreset: LayoutPreset;
  modules: ModuleDraft[];
  draftRevision: number;
  createdByIdempotency: { key: string; requestHash: string };
  /** Fork base, persisted; unchanged by reads/saves/rollbacks. */
  baseContentRevisionId: string | null;
  /** Informational mirror; the authoritative token is computed on GET draft. */
  expectedPublishedRevisionId: string | null;
  updatedAt: string;
}

export type AuthoringAction = "create" | "publish" | "rollback";
export type RuntimeAction = AuthoringAction | "syllabus-activate" | "version-generate";
export type EventPhase = "started" | "completed" | "aborted";

export interface IdempotencyEvent {
  id: string;
  ts: string;
  key: string;
  courseId: string;
  action: RuntimeAction;
  requestHash: string;
  phase: EventPhase;
  result?: unknown;
  /** syllabus activate 的目标修订（activation identity 之一，spec §5.7）。authoring 事件无此字段。 */
  targetSyllabusRevisionId?: string;
}

export interface CurrentPointer {
  revisionId: string | null;
  idempotency: { key: string; requestHash: string } | null;
}

export interface PublishedManifest {
  schemaVersion: 1;
  contentRevisionId: string;
  draftRevision: number;
  idempotency: { key: string; requestHash: string };
  publishedAt: string;
  course: {
    id: string;
    title: string;
    description: string;
    language: string;
    layoutPreset: LayoutPreset;
    modules: ModuleDraft[];
  };
  files: Array<{ path: string; size: number; sha256: string }>;
}

/**
 * Create payload — lessons deliberately carry NO content: a new course is an
 * unmounted skeleton and the service materializes content: null when writing
 * the draft (mounting happens later in the map editor). Reusing CreateModuleInput
 * here keeps the type system from demanding a content field that the wizard,
 * route tests, and acceptance flow never send.
 */
export interface CreateLessonInput {
  id: string;
  title: string;
  goal?: string;
}

export interface CreateModuleInput {
  id: string;
  title: string;
  lessons: CreateLessonInput[];
}

export interface CreateCourseInput {
  id: string;
  title: string;
  description: string;
  language: string;
  layoutPreset: LayoutPreset;
  modules: CreateModuleInput[];
}

export interface PublishInput {
  draftRevision: number;
  expectedPublishedRevisionId: string | null;
}

export interface PublishResult {
  revisionId: string;
  publishedAt: string;
}
