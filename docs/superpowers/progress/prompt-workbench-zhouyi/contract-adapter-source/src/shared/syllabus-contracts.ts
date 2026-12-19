import type { RuntimeMode } from "./adaptive-contracts.js";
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

/**
 * 学习负载规则（spec 2026-09-14 §5.1）：metric/target 为开放字符串（如
 * "vocabulary-entry-count"/"vocabulary-grid.entries"），maximum 为 null = 不设上限；
 * 未声明的负载维度不得被默认规则约束。
 */
export interface LearningLoadRule {
  metric: string;
  target: string;
  maximum: number | null;
  unit: string;
}

/** 互动节奏策略（spec 2026-09-21 §13）：通用必填；legacy 读取边界合成固定默认值。 */
export interface InteractionPolicy {
  pacing: string;
  attemptBeforeFeedback: boolean;
  progressionRule: string;
}

/** 掌握与复习策略（spec 2026-09-21 §13）：完成证据 ≠ 掌握证据，规则由 Contract 显式声明。 */
export interface MasteryPolicy {
  completionEvidence: string[];
  masteryEvidence: string[];
  reviewTrigger: string;
  promotionRule: string;
}

/**
 * 通用学习设计契约（spec 2026-09-14 §5.1）：AI 推导的「如何教」中间契约，
 * 大纲与 Version 生成共同消费。字段全部是开放字符串/数组——courseMode 只是
 * 模型对教学模式的解释标签，绝不允许成为服务端分支条件（§4.3）。
 * 2026-09-21 起 interactionPolicy/masteryPolicy 必填：新课程必须由生成器显式
 * 返回；旧数据在读取边界注入兼容默认（course-intent.withLegacyPolicyDefaults）。
 */
export interface LearningDesignContract {
  courseMode: string;
  learnerLevel: string;
  competencyGoal: string;
  competencyVerbs: string[];
  progression: Array<{
    stage: string;
    purpose: string;
    expectedEvidence: string[];
  }>;
  learningUnit: {
    label: string;
    rationale: string;
    expectedScope: string;
  };
  assessment: {
    purpose: string;
    formats: string[];
    relationshipPattern: string;
    feedbackMode: string;
  };
  contentPolicy: {
    requiredSections: string[];
    optionalSections: string[];
    excludedSections: string[];
    loadRules: LearningLoadRule[];
  };
  interactionPolicy: InteractionPolicy;
  masteryPolicy: MasteryPolicy;
  grounding: {
    userSources: string[];
    authorityBoundary: string;
    freshnessRequirement: string;
  };
}

// ---- 自主课程设计（spec 2026-09-21 §6）：CourseSeed / 推断元数据 / Contract 持久化记录 ----

/** 用户原始意图：只有一个自然语言字段是必填，参考资料有界可选。 */
export interface CourseSeed {
  seed: string;
  references?: UserReference[];
  source: "user";
}

/** AI 推断的假设：value 可能被用户修正，必须可追溯来源与置信度。 */
export interface Assumption {
  key: string;
  value: string;
  source: "ai-inferred" | "project-default" | "user-reference" | "legacy-data";
  confidence: "high" | "medium" | "low";
  userCorrectionImpact: "local" | "contract-wide" | "syllabus-wide";
}

/** Contract 规则的来源证据：rulePath 指向 Contract 内字段路径。 */
export interface ContractEvidence {
  rulePath: string;
  source: "seed" | "reference" | "legacy-data" | "ai-inferred";
  note: string;
}

/** 未解决项：severity=blocking 时不得 approve（Task 2 Gate 裁定）。 */
export interface UnresolvedItem {
  key: string;
  reason: string;
  severity: "informational" | "needs-confirmation" | "blocking";
}

/** Contract 草稿（course 作用域，独立于 SyllabusDraft 持久化；spec §13.1）。 */
export interface ContractDraftRecord {
  /** Original provider response, retained for production generation audit. */
  generationResponseRaw?: string;
  /** Verified path spelling conversions; raw responses are stored separately. */
  evidencePathNormalization?: Array<{ index: number; from: string; to: string; reason: "verified-contract-prefix" }>;
  courseId: string;
  seed: CourseSeed;
  draftRevision: number;
  contract: LearningDesignContract;
  assumptions: Assumption[];
  evidence: ContractEvidence[];
  unresolved: UnresolvedItem[];
  updatedAt: string;
  /** 上一次成功写入的 revise 请求凭据（同键同体重放判定；服务端内部字段，不进 DTO）。 */
  lastRequest?: FineTuneRequestStamp;
}

/** 不可变 Contract revision 包的 content.json 载荷（rev-N 包内）。 */
export interface ContractRevisionContent {
  generationResponseRaw?: string;
  evidencePathNormalization?: ContractDraftRecord["evidencePathNormalization"];
  seed: CourseSeed;
  /** 批准时的草稿修订号（溯源）。 */
  draftRevision: number;
  contract: LearningDesignContract;
  assumptions: Assumption[];
  evidence: ContractEvidence[];
  unresolved: UnresolvedItem[];
}

/** 不可变 Contract revision 包的 manifest.json（身份 + 内容哈希）。 */
export interface ContractRevisionManifest {
  schemaVersion: 1;
  contractRevisionId: string; // "ctr-" + 16 hex，不透明/不可变/路径安全
  courseId: string;
  revisionNumber: number;
  approvedAt: string;
  contentSha256: string; // content.json 实际字节的 sha256
}

/** current.json 指针：绝不指向不存在的包（写入顺序：先包后指针）。 */
export interface ContractCurrentPointer {
  contractRevisionId: string;
  revisionNumber: number;
}

/** 已批准 Contract 的读取形态。 */
export interface ApprovedContract {
  manifest: ContractRevisionManifest;
  content: ContractRevisionContent;
}

// ---- Contract HTTP DTO（spec 2026-09-21 §7.3）----

export interface ContractDraftDTO {
  status: "draft";
  courseId: string;
  seed: CourseSeed;
  draftRevision: number;
  contract: LearningDesignContract;
  assumptions: Assumption[];
  evidence: ContractEvidence[];
  unresolved: UnresolvedItem[];
  updatedAt: string;
}

export interface ApprovedContractDTO {
  status: "approved";
  courseId: string;
  contractRevisionId: string;
  revisionNumber: number;
  approvedAt: string;
  seed: CourseSeed;
  draftRevision: number;
  contract: LearningDesignContract;
  assumptions: Assumption[];
  evidence: ContractEvidence[];
  unresolved: UnresolvedItem[];
}

/** 用户参考资料（B-1 第二层 / spec 2026-09-14）：只来自请求输入，不引入联网检索。 */
export interface UserReference {
  label: string;
  content: string;
}

/** course 级教学规范（spec §5.4；2026-09-14 起以 learningDesign 为核心）。 */
export interface TeachingNorms {
  languageStyle: string;
  learningDesign: LearningDesignContract;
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
  /** 生成该大纲时绑定的已批准 Contract（Task 3 写入 draft；Task 4 扩展到 revision 包）。 */
  contractRevisionId?: string;
  /** 上一次成功写入的微调请求（键 + 体哈希）；用于「写入成功但响应丢失」的同键同体重放。 */
  lastRequest?: FineTuneRequestStamp;
  /** 生成时使用的用户参考资料（有界；幂等重放比较 + 微调 grounding 上下文）。 */
  references?: UserReference[];
}

/** 激活后的 SyllabusRevision 持久化内容（rev-N content.json）。title 属 course，不入 revision。 */
export interface SyllabusRevisionContent {
  runtimeMode?: RuntimeMode;
  description: string;
  userBrief: string;
  teachingNorms: TeachingNorms;
  versionBlueprints: VersionBlueprint[];
  /** 生成该修订时使用的用户参考资料（grounding 连续性：激活后 fork 微调仍可回传；legacy 数据无此字段）。 */
  references?: UserReference[];
  /** 生成该修订时绑定的已批准 Contract（Task 4；shim/历史修订无此字段 = 无绑定）。 */
  contractRevisionId?: string;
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
  /** 与 content.contractRevisionId 同源（存在时必须一致；历史包无此字段）。 */
  contractRevisionId?: string;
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
  contractRevisionId?: string;
}

export interface ActivatedSyllabusDTO {
  runtimeMode?: RuntimeMode;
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
  state: "contract-draft" | "contract-approved" | "draft" | "activated";
  currentSyllabusRevisionId: string | null;
  draftRevision: number | null;
  contractRevisionId: string | null;
  updatedAt: string | null;
}

export interface GenerateOutlineResult {
  courseId: string;
  draft: SyllabusDraftDTO;
}

export interface ActivateSyllabusResult {
  courseId: string;
  overview: SyllabusCourseOverviewDTO;
  /** 激活后首个 Version 预生成调度结果（design 2026-09-24；未装配调度器时缺省）。 */
  firstVersionPrefetch?: {
    blueprintId: string;
    outcome: "scheduled" | "existing-job" | "existing-snapshot" | "failed";
    jobId?: string;
    snapshotId?: string;
    status?: string;
    errorCode?: string;
  };
}
