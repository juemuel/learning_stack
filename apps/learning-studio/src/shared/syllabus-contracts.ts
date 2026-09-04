export type CourseKind = "new" | "legacy-adapter";

export interface Boundaries {
  professional: string[];
  safety: string[];
  copyright: string[];
}

/** VersionBlueprint 最小字段（spec §5.2）。大纲确认停止于此；不得携带任何内容/题目。 */
export interface VersionBlueprint {
  id: string; // 例 "v1"；稳定，slug 字符集
  title: string;
  introduction: string;
  learningGoal: string;
  scope: string;
  estimatedStudyTime: string;
  boundaries: Boundaries;
}

/** course 级教学/学科规范（spec §5.4；S-B 生成上下文消费；字段可扩展不做闭合）。 */
export interface TeachingNorms {
  languageStyle: string;
  perInteractionLoad: { maxNewVocabulary: number; maxGrammarPoints: number };
  interactionRules: string[];
  requiredContentSections: string[];
}

/** AI 生成的整份大纲内容（course 级 + 路线）。未激活 = draft；激活后入 rev-N content.json。 */
export interface OutlineDraft {
  title: string;
  description: string;
  teachingNorms: TeachingNorms;
  versionBlueprints: VersionBlueprint[];
}

/** 最近一次微调请求的幂等凭据（同键同体重放判定，spec §14.3 PUT 带 Idempotency-Key）。服务端内部字段，不进 DTO。 */
export interface FineTuneRequestStamp {
  key: string;
  requestHash: string;
}

/** 持久化的大纲草稿（工作副本，courseId 作用域）。 */
export interface SyllabusDraft extends OutlineDraft {
  courseId: string;
  userBrief: string;
  draftRevision: number;
  updatedAt: string;
  /** 上一次成功写入的微调请求（键 + 体哈希）；用于「写入成功但响应丢失」的同键同体重放。 */
  lastRequest?: FineTuneRequestStamp;
}

/** 激活后的 SyllabusRevision 持久化内容（rev-N content.json）。title 属 course，不入 revision。 */
export interface SyllabusRevisionContent {
  description: string;
  userBrief: string;
  teachingNorms: TeachingNorms;
  versionBlueprints: VersionBlueprint[];
}

/** 激活身份：rev-N manifest 与 current.json 都记录这组（spec §5.7）。 */
export interface ActivationIdentity {
  eventId: string;
  key: string;
  requestHash: string;
  targetSyllabusRevisionId: string;
}

/** 课程大纲指针（乐观令牌来源，spec §5.6/§14.2）。 */
export interface SyllabusCurrentPointer {
  syllabusRevisionId: string | null;
  revisionNumber: number | null;
  activation: ActivationIdentity | null;
}

export interface SyllabusManifest {
  schemaVersion: 1;
  revisionId: string; // "rev-N"
  syllabusRevisionId: string; // "syl-..." 不透明稳定 id
  revisionNumber: number;
  courseId: string;
  /** 激活时的课程标题（title 不入 revision content，但必须随不可变包留存——崩溃恢复的修复来源）。 */
  courseTitle: string;
  activation: ActivationIdentity;
  baseSyllabusRevisionId: string | null;
  activatedAt: string;
  contentSha256: string; // content.json 实际字节的 sha256
}

/** Course 容器记录（kind:"new"），courseId 目录下 course.json。 */
export interface SyllabusCourseRecord {
  courseId: string;
  title: string;
  kind: "new";
  currentSyllabusRevisionId: string | null;
  createdAt: string;
}

// ---- 客户端/HTTP DTO ----
export interface SyllabusDraftDTO extends OutlineDraft {
  draftRevision: number;
  userBrief?: string;
}

export interface ActivatedSyllabusDTO {
  syllabusRevisionId: string;
  revisionNumber: number;
  activatedAt: string;
  baseSyllabusRevisionId: string | null;
  content: SyllabusRevisionContent;
}

export interface SyllabusCourseOverviewDTO {
  courseId: string;
  title: string;
  kind: "new";
  hasSnapshots: boolean; // true → 大纲已锁定
  locked: boolean; // 与 hasSnapshots 同义，供 UI 直用
  expectedCurrentSyllabusRevisionId: string | null;
  draft: SyllabusDraftDTO | null; // 存在未激活微调时返回
  current: ActivatedSyllabusDTO | null;
}

export interface AiCourseSummaryRow {
  courseId: string;
  title: string;
  state: "draft" | "activated";
  currentSyllabusRevisionId: string | null;
  draftRevision: number | null;
  updatedAt: string | null;
}

export interface GenerateOutlineResult {
  courseId: string;
  draft: SyllabusDraftDTO;
}

export interface ActivateSyllabusResult {
  courseId: string;
  overview: SyllabusCourseOverviewDTO;
}
