/**
 * 学习记录契约（spec §8；S-B MVP）。LearningSession 是行为记录，不属于内容层级；
 * attempts 内嵌于会话（MVP 单学习者文件存储；裁定 1）。
 */

export type ActivityState = "not-started" | "in-progress" | "completed";

export interface ActivityProgressEntry {
  activityId: string;
  state: ActivityState;
}

/** 学习端 attempt 记录（spec §8.5）：判定在服务端，答案原文不落盘（仅结果与反馈已由响应返回）。 */
export interface LearningAttemptRecord {
  attemptId: string;
  bindingId: string;
  questionId: string;
  activityId: string;
  result: "correct" | "incorrect" | "self-checked" | "recalled";
  submittedAt: string;
  /** 判定来源（design 2026-09-22 §6.3）：ai = rule 判错后经 AI 语义判定（可升级 correct）；
   * 旧记录与 rule 判定无字段 = rule。读取兼容，不改写磁盘。 */
  judgedBy?: "rule" | "ai";
}

/** LearningSession（spec §8.3）：创建时固定快照，断点恢复靠 lastActivityId。 */
export interface LearningSessionRecord {
  sessionId: string;
  courseId: string;
  syllabusRevisionId: string;
  blueprintId: string;
  snapshotId: string;
  /** MVP 固定 "default"（单学习者）；多学习者引入时为真实身份键。 */
  learnerId: string;
  /** 会话创建幂等键（同键重复创建 → 幂等恢复，spec §8.3/§14.3）。 */
  key: string;
  requestHash: string;
  lastActivityId: string;
  activityProgress: ActivityProgressEntry[];
  attempts: LearningAttemptRecord[];
  startedAt: string;
  endedAt: string | null;
}

/** 课程主线进度（服务端推导写入；完成 = 快照全部 Activity 达标，spec §8.2）。 */
export interface CourseProgressRecord {
  courseId: string;
  syllabusRevisionId: string;
  completedBlueprintIds: string[];
  completedAt: Record<string, string>;
  updatedAt: string;
}
