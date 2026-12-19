import type { GenerationService, TriggerResult } from "./generation-service.js";
import { runtimeModeOf } from "../../shared/adaptive-contracts.js";

/** 预生成触发原因：只进日志与验收，不参与业务身份（design 2026-09-24 §3）。 */
export type PrefetchReason = "syllabus-activated" | "version-completed" | "startup-compensation";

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

/** 启动补偿扫描（design §6）：单门课程不满足补调度条件的原因。 */
export type CompensationSkipReason = "not-activated" | "no-blueprint" | "runtime-mode";

export interface StartupCompensationResult {
  courseId: string;
  syllabusRevisionId?: string;
  blueprintId?: string;
  /**
   * scheduled = 本次补建 Job；existing-snapshot / existing-job = 已有快照或 Job（含 failed，
   * 只保留状态不重试）；skipped = 不满足补调度条件；failed = 读取或调度失败。
   */
  outcome: "scheduled" | "existing-snapshot" | "existing-job" | "skipped" | "failed";
  jobId?: string;
  /** existing-job：被保留的 Job 状态。 */
  jobStatus?: VersionGenerationStatus["status"];
  skippedBecause?: CompensationSkipReason;
  errorCode?: string;
}

export interface StartupCompensationSummary {
  scanned: number;
  scheduled: number;
  existingSnapshot: number;
  existingJob: number;
  skipped: number;
  failed: number;
  results: StartupCompensationResult[];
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
   * 启动补偿扫描（design §6；在 startupGenerationRecovery 之后、开始监听之前调用一次）：
   * 每门当前激活大纲的首版本——无快照且无同身份 Job 才补调度；已有 Job（含 failed）只保留
   * 状态、不自动重试；已有快照不覆盖。只处理 version-snapshot 运行模式（adaptive-activity
   * 不走版本预生成）。单门课程的读取或调度失败只记日志，不阻塞启动。
   */
  async startupCompensation(
    warn: (message: string) => void = (message) => console.warn(message)
  ): Promise<StartupCompensationSummary> {
    const summary: StartupCompensationSummary = {
      scanned: 0, scheduled: 0, existingSnapshot: 0, existingJob: 0, skipped: 0, failed: 0, results: []
    };
    const counter = {
      scheduled: "scheduled",
      "existing-snapshot": "existingSnapshot",
      "existing-job": "existingJob",
      skipped: "skipped",
      failed: "failed"
    } as const;
    for (const courseId of await this.generation.deps.syllabus.listCourseIds()) {
      const result = await this.compensateCourse(courseId, warn);
      summary.scanned += 1;
      summary[counter[result.outcome]] += 1;
      summary.results.push(result);
    }
    return summary;
  }

  private async compensateCourse(
    courseId: string,
    warn: (message: string) => void
  ): Promise<StartupCompensationResult> {
    try {
      const syllabus = this.generation.deps.syllabus;
      const pointer = await syllabus.readCurrentPointer(courseId);
      if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) {
        return { courseId, outcome: "skipped", skippedBecause: "not-activated" };
      }
      const scoped = { courseId, syllabusRevisionId: pointer.syllabusRevisionId };
      const revision = await syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      // 已激活的大纲包读不回来 = 完整性异常：无法补调度，记日志交运维裁决
      if (revision === null) {
        warn(`[prefetch] startup compensation cannot read the activated revision of course ${courseId}`);
        return { ...scoped, outcome: "failed", errorCode: "REVISION_UNREADABLE" };
      }
      if (revision.content.versionBlueprints.length === 0) {
        return { ...scoped, outcome: "skipped", skippedBecause: "no-blueprint" };
      }
      if (runtimeModeOf(revision.content) !== "version-snapshot") {
        return { ...scoped, outcome: "skipped", skippedBecause: "runtime-mode" };
      }
      const first = revision.content.versionBlueprints[0]!;
      const targeted = { ...scoped, blueprintId: first.id };
      const status = await this.generationStatusForVersion(courseId, pointer.syllabusRevisionId, first.id);
      if (status.status === "succeeded") return { ...targeted, outcome: "existing-snapshot" };
      // 同身份 Job 一律保留（queued/running 由 generation recovery 接管；failed 不自动重试）
      if (status.status !== "not-started") {
        return { ...targeted, outcome: "existing-job", jobId: status.jobId, jobStatus: status.status, errorCode: status.errorCode };
      }
      const scheduled = await this.schedule({
        courseId,
        syllabusRevisionId: pointer.syllabusRevisionId,
        blueprintId: first.id,
        reason: "startup-compensation"
      });
      // 检查与调度之间出现同身份 Job 或快照（并发激活/手动入口）时调度器回答 existing-*，不重复建 Job
      return { ...targeted, outcome: scheduled.outcome, jobId: scheduled.jobId, jobStatus: scheduled.status, errorCode: scheduled.errorCode };
    } catch (error) {
      const code = (error as { code?: string }).code ?? "COMPENSATION_ERROR";
      warn(`[prefetch] startup compensation failed for course ${courseId}: ${error instanceof Error ? error.message : String(error)}`);
      return { courseId, outcome: "failed", errorCode: code };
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
