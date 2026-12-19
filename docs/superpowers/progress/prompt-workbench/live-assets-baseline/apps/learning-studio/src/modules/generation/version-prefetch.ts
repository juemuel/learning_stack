import type { GenerationService, TriggerResult } from "./generation-service.js";

/** 预生成触发原因：只进日志与验收，不参与业务身份（design 2026-09-24 §3）。 */
export type PrefetchReason = "syllabus-activated" | "version-completed";

export type PrefetchResult = {
  courseId: string;
  syllabusRevisionId: string;
  blueprintId: string;
  reason: PrefetchReason;
  outcome: "scheduled" | "existing-job" | "existing-snapshot" | "failed";
  jobId?: string;
  snapshotId?: string;
  status?: "queued" | "running" | "succeeded" | "failed" | "recovery-required";
  errorCode?: string;
};

export interface VersionPrefetchScheduler {
  schedule(input: {
    courseId: string;
    syllabusRevisionId: string;
    blueprintId: string;
    reason: PrefetchReason;
  }): Promise<PrefetchResult>;
}

/** 版本生成状态（供课程总览/学习页一次性读取；design §5）。 */
export interface VersionGenerationStatus {
  status: "not-started" | "queued" | "running" | "succeeded" | "failed" | "recovery-required";
  jobId?: string;
  snapshotId?: string;
  errorCode?: string;
}

/** 稳定幂等 key：同一 (syllabusRevisionId, blueprintId) 永远同一 key（design §3）。 */
export function prefetchKey(syllabusRevisionId: string, blueprintId: string): string {
  return `version-prefetch:${syllabusRevisionId}:${blueprintId}`;
}

/**
 * 基于 GenerationService 的预生成调度器：复用 trigger 的快照/Job 去重规则，
 * 走 persist-then-fail 内部入口（provider 缺失 → Job 落盘后以 AI_UNAVAILABLE
 * 可见失败，不丢失触发意图）。调度自身不持锁（activate/completeVersion 在锁外调用）。
 */
export class GenerationBackedPrefetchScheduler implements VersionPrefetchScheduler {
  constructor(private readonly generation: GenerationService) {}

  async schedule(input: {
    courseId: string;
    syllabusRevisionId: string;
    blueprintId: string;
    reason: PrefetchReason;
  }): Promise<PrefetchResult> {
    const base = {
      courseId: input.courseId,
      syllabusRevisionId: input.syllabusRevisionId,
      blueprintId: input.blueprintId,
      reason: input.reason
    };
    try {
      // 快照前置检查：已有快照 → existing-snapshot（不进 Job 解析；schedulePrefetch 的
      // 同键重放检查先于快照检查，此顺序保证生成完成后的重复调度永远回答快照）
      if (await this.generation.deps.versions.hasSnapshotAt(input.courseId, input.syllabusRevisionId, input.blueprintId)) {
        const snapshots = await this.generation.deps.versions.listSnapshots(
          input.courseId,
          input.syllabusRevisionId,
          input.blueprintId
        );
        return {
          ...base,
          outcome: "existing-snapshot",
          snapshotId: snapshots[snapshots.length - 1],
          status: "succeeded"
        };
      }
      const result: TriggerResult = await this.generation.schedulePrefetch(
        input.courseId,
        input.blueprintId,
        prefetchKey(input.syllabusRevisionId, input.blueprintId),
        input.syllabusRevisionId
      );
      if (result.outcome === "existing") {
        return { ...base, outcome: "existing-snapshot", snapshotId: result.snapshotId, status: "succeeded" };
      }
      if (result.outcome === "stale") {
        // 指针已前移（fork/重激活的防御网）：不建 Job，映射为 failed(SYLLABUS_CHANGED)
        return { ...base, outcome: "failed", errorCode: "SYLLABUS_CHANGED" };
      }
      return {
        ...base,
        outcome: result.created ? "scheduled" : "existing-job",
        jobId: result.job.jobId,
        status: result.job.status as PrefetchResult["status"]
      };
    } catch (error) {
      // 业务性拒绝（VERSION_NOT_FOUND 等）→ failed，不上抛（调度绝不阻塞主线，design §4）
      const code = (error as { code?: string }).code ?? "SCHEDULER_ERROR";
      console.warn(`[prefetch] schedule failed (${input.reason} ${input.blueprintId}):`, code);
      return { ...base, outcome: "failed", errorCode: code };
    }
  }

  /**
   * 版本生成状态查询（design §5）：快照优先（succeeded）；否则同身份 Job 的最新状态；
   * 无 Job → not-started。失败态保留 jobId 与最后一次 errorCode（重试走原 Job retry）。
   */
  async generationStatusForVersion(
    courseId: string,
    syllabusRevisionId: string,
    blueprintId: string
  ): Promise<VersionGenerationStatus> {
    const versions = this.generation.deps.versions;
    const jobs = this.generation.deps.jobs;
    if (await versions.hasSnapshotAt(courseId, syllabusRevisionId, blueprintId)) {
      const snapshots = await versions.listSnapshots(courseId, syllabusRevisionId, blueprintId);
      const snapshotId = snapshots[snapshots.length - 1];
      return { status: "succeeded", snapshotId };
    }
    const job = await jobs.findByBusinessIdentity(courseId, syllabusRevisionId, blueprintId);
    if (job === null) return { status: "not-started" };
    const failed = job.status === "failed" ? { errorCode: job.attempts.at(-1)?.errorCode ?? undefined } : {};
    return { status: job.status, jobId: job.jobId, ...failed };
  }
}
