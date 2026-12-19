import { runtimeModeOf } from "../../shared/adaptive-contracts.js";
import { createHash } from "node:crypto";
import type { AuthoringErrorCode } from "../../shared/api-contracts.js";
import type { IdempotencyEvent } from "../../shared/authoring-contracts.js";
import type { SyllabusRevisionContent, SyllabusCurrentPointer, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";
import type { VersionSnapshotManifest } from "../../shared/version-contracts.js";
import { AIGatewayError } from "../ai/ai-gateway.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { EventLog } from "../authoring/event-log.js";
import { newJobId, type GenerationJobRecord, type GenerationJobStore } from "./job-store.js";
import { runQualityGate, QUALITY_GATE_VERSION } from "./quality-gate.js";
import type { LearningDesignReviewer } from "../syllabus/learning-design-quality-gate.js";
import type { VersionGenerationStrategy, VersionGenerationContext } from "./version-generator.js";
import type { ContractStore } from "../syllabus/contract-store.js";
import type { SyllabusStore } from "../syllabus/syllabus-store.js";
import type { VersionStore } from "./version-store.js";

/** 局部 requestHash：与 syllabus-service 同构（不跨模块导出再造共享依赖）。 */
function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function lastAttempt(job: GenerationJobRecord) {
  return job.attempts[job.attempts.length - 1];
}

export interface GenerationServiceDeps {
  syllabus: SyllabusStore;
  /** 课程 Contract 存储（Task 5 复核补丁：新 Version 只能绑定当前已批准 revision）。 */
  contractStore: ContractStore;
  versions: VersionStore;
  jobs: GenerationJobStore;
  events: EventLog;
  /** 与 authoring/syllabus 共享的课程级锁（spec §9.2：生成提交与 activate 同锁）。 */
  lock: CourseLock;
  /** null = 未配置 provider：trigger 直接 503 AI_UNAVAILABLE，绝不静默回落（裁定 2/B.4）。 */
  generator: VersionGenerationStrategy | null;
  /** 写入 manifest.metadata.generatorStrategy（"fake-v1" | "one-shot-v1"）。 */
  strategyName: string;
  /** 可选语义审查器（spec §8.3 seam）：缺省 null = 仅确定性门，显式可观测。 */
  reviewer?: LearningDesignReviewer | null;
}

export type TriggerResult =
  | { outcome: "job"; job: GenerationJobRecord; created: boolean }
  | { outcome: "existing"; snapshotId: string }
  /** 仅预生成内部可达：期望的 syllabusRevisionId 已不是 current（防御网，design §3.1）。 */
  | { outcome: "stale" };

/** HTTP 对外语义类型：trigger 不携带 expectedSyllabusRevisionId，stale 不可达。 */
export type HttpTriggerResult = Exclude<TriggerResult, { outcome: "stale" }>;

type ReconcileOutcome = "succeeded" | "failed" | "recovery-required";

/**
 * Version 生成编排（spec §6/§9；设计包 B.1/B.2/B.6）：
 * - trigger：幂等（同键同体返回原 Job、异体 409）、同身份在途复用（不并行生成）、
 *   快照已留存直接返回 existing（永不重新生成）；Job 先落盘（queued）再执行。
 * - 执行：started 事件 → running → 生成（锁外）→ 机器质量门 → 课程级锁内重核 current
 *   指针（不一致 → SYLLABUS_CHANGED、临时包丢弃）→ 原子快照落盘 → completed → succeeded。
 * - startupGenerationRecovery：queued 自动续跑；running 按快照/manifest/事件对账成
 *   succeeded / failed(retryable) / recovery-required+隔离；`.generating-*` 清理。
 */
export class GenerationService {
  /** 进程内执行互斥（同 jobId 不并行执行；跨进程不在 MVP 范围）。 */
  private readonly executing = new Set<string>();

  constructor(readonly deps: GenerationServiceDeps) {}

  /** 语义审查模式诊断（spec §8.3：不得静默假装完成语义审查）。 */
  get reviewMode(): "deterministic-only" | "ai-augmented" {
    return this.deps.reviewer ? "ai-augmented" : "deterministic-only";
  }

  async trigger(courseId: string, blueprintId: string, idempotencyKey: string): Promise<HttpTriggerResult> {
    const requestHash = hashRequest({ courseId, blueprintId });
    const result = await this.resolveGeneration(courseId, blueprintId, idempotencyKey, requestHash, { requireProvider: true });
    if (result.outcome === "job") void this.executeAttempt(result.job.jobId);
    return result as HttpTriggerResult; // requireProvider 路径无 expectedSyllabusRevisionId → stale 不可达
  }

  /**
   * 服务端预生成入口（design 2026-09-24 §3.1 双路径纪律）：persist-then-fail——
   * 不做 provider fail-fast（Job 先落盘，attempt 以可见 failed(AI_UNAVAILABLE) 收场）。
   * expectedSyllabusRevisionId 参与指针一致性防御（不等 → stale，不建 Job）。
   * HTTP trigger 的对外语义（503 fail-fast / 幂等 / retry）逐字节不变。
   */
  async schedulePrefetch(
    courseId: string,
    blueprintId: string,
    idempotencyKey: string,
    expectedSyllabusRevisionId: string
  ): Promise<TriggerResult> {
    const requestHash = hashRequest({ courseId, blueprintId });
    const result = await this.resolveGeneration(courseId, blueprintId, idempotencyKey, requestHash, {
      requireProvider: false,
      expectedSyllabusRevisionId
    });
    if (result.outcome === "job") void this.executeAttempt(result.job.jobId);
    return result;
  }

  private async resolveGeneration(
    courseId: string,
    blueprintId: string,
    idempotencyKey: string,
    requestHash: string,
    options: { requireProvider: boolean; expectedSyllabusRevisionId?: string }
  ): Promise<TriggerResult> {
    return this.deps.lock.withLock(courseId, async () => {
      const { pointer, blueprints } = await this.requireCurrentRevision(courseId);
      const syllabusRevisionId = pointer.syllabusRevisionId!;
      const revision = await this.deps.syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      if (revision && runtimeModeOf(revision.content) === "adaptive-activity") throw new AuthoringError(409, "RUNTIME_MODE_CONFLICT", "Use adaptive learning continue for this revision");
      if (options.expectedSyllabusRevisionId !== undefined && syllabusRevisionId !== options.expectedSyllabusRevisionId) {
        return { outcome: "stale" };
      }
      if (!blueprints.some((blueprint) => blueprint.id === blueprintId)) {
        throw new AuthoringError(404, "VERSION_NOT_FOUND", `当前大纲中不存在版本 ${blueprintId}`);
      }

      // ① 同键重放：本课程任一 Job 的原 generate 键命中 → 返回原 Job 当前状态
      const all = await this.deps.jobs.listAll();
      const sameKey = all.find((job) => job.courseId === courseId && job.attempts[0]?.key === idempotencyKey);
      if (sameKey !== undefined) {
        if (sameKey.attempts[0].requestHash !== requestHash) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 Idempotency-Key 已用于不同的生成请求");
        }
        const current = (await this.deps.jobs.get(sameKey.jobId)) ?? sameKey;
        return { outcome: "job", job: current, created: false };
      }

      // ② 快照已留存 → 直接进入学习，永不重新生成（spec §6.1/§9.3）
      if (await this.deps.versions.hasSnapshotAt(courseId, syllabusRevisionId, blueprintId)) {
        const snapshots = await this.deps.versions.listSnapshots(courseId, syllabusRevisionId, blueprintId);
        const snapshotId = snapshots[snapshots.length - 1];
        if (snapshotId !== undefined) return { outcome: "existing", snapshotId };
      }

      // ③ 同身份已有 Job：一律返回该 Job（2023-09-23 修订，详见 trigger 注释）
      const existing = await this.deps.jobs.findByBusinessIdentity(courseId, syllabusRevisionId, blueprintId);
      if (existing !== null) {
        return { outcome: "job", job: existing, created: false };
      }

      // ④ provider 检查仅 HTTP fail-fast 路径执行；预生成 persist-then-fail（design §3.1）
      if (options.requireProvider && this.deps.generator === null) {
        throw new AuthoringError(503, "AI_UNAVAILABLE", "未配置 AI provider（需 LEARNING_STUDIO_AI_BASE_URL 与 LEARNING_STUDIO_AI_MODEL；开发离线模式可设 LEARNING_STUDIO_VERSION_GENERATOR=fake）");
      }

      // ⑤ Job 先持久化（queued）再执行
      return {
        outcome: "job",
        job: await this.deps.jobs.create({
          jobId: newJobId(),
          courseId,
          syllabusRevisionId,
          blueprintId,
          key: idempotencyKey,
          requestHash
        }),
        created: true
      };
    });
  }

  /** 显式 retry（spec §9.1）：恢复原 Job（attemptNo+1、retry 自有键）；in-flight/成功为幂等 no-op。 */
  async retry(jobId: string, idempotencyKey: string): Promise<GenerationJobRecord> {
    const job = await this.deps.jobs.get(jobId);
    if (job === null) throw new AuthoringError(404, "JOB_NOT_FOUND");
    if (job.status === "queued" || job.status === "running" || job.status === "succeeded") {
      return job; // 幂等 no-op
    }
    if (job.status === "recovery-required") {
      throw new AuthoringError(409, "RECOVERY_REQUIRED", "该 Job 对账无法安全恢复，拒绝 retry");
    }
    if (!this.isRetryable(job)) {
      const code = (lastAttempt(job).errorCode ?? "AI_UNAVAILABLE") as AuthoringErrorCode;
      throw new AuthoringError(409, code);
    }
    // 同 retry 键重放（已 requeue 过）→ 幂等返回现状
    if (job.attempts.some((attempt) => attempt.key === idempotencyKey)) {
      return (await this.deps.jobs.get(jobId)) ?? job;
    }
    const requeued = await this.deps.jobs.requeue(jobId, {
      key: idempotencyKey,
      requestHash: hashRequest({ jobId })
    });
    void this.executeAttempt(requeued.jobId);
    return requeued;
  }

  async status(jobId: string): Promise<GenerationJobRecord> {
    const job = await this.deps.jobs.get(jobId);
    if (job === null) throw new AuthoringError(404, "JOB_NOT_FOUND");
    return job;
  }

  private isRetryable(job: GenerationJobRecord): boolean {
    if (job.status !== "failed") return false;
    const code = lastAttempt(job).errorCode;
    return code !== null && ["AI_UNAVAILABLE", "SCHEMA_FAILED", "QUALITY_GATE_FAILED", "ID_CONFLICT"].includes(code);
  }

  /** 单次 attempt 执行（containment：一切异常尽力对账后吞掉，fire-and-forget 安全）。 */
  private async executeAttempt(jobId: string): Promise<void> {
    // 进程内互斥：同一 Job 不并行执行（同步 check-and-add，先于任何 await）
    if (this.executing.has(jobId)) return;
    this.executing.add(jobId);
    try {
      const claimed = await this.deps.jobs.get(jobId);
      if (claimed === null || claimed.status !== "queued") return; // 已被接手/终态 → no-op
      await this.runAttempt(claimed);
    } catch (error) {
      // 尽力对账：若快照实际已提交则闭合为成功，否则 abort + failed（映射 errorCode）
      const current = (await this.deps.jobs.get(jobId).catch(() => null)) ?? null;
      if (current !== null) {
        const fallback = this.mapExecutionError(error);
        await this.reconcileRunningJob(current, fallback).catch(() => {});
      }
    } finally {
      this.executing.delete(jobId);
    }
  }

  private async runAttempt(claimed: GenerationJobRecord): Promise<void> {
    const jobId = claimed.jobId;
    const attempt = lastAttempt(claimed);
    let started: IdempotencyEvent | null = null;
    try {
      started = await this.deps.events.appendStarted({
        key: attempt.key,
        courseId: claimed.courseId,
        action: "version-generate",
        requestHash: attempt.requestHash,
        targetSyllabusRevisionId: claimed.syllabusRevisionId
      });
      await this.deps.jobs.markRunning(jobId, { attemptNo: attempt.attemptNo, eventId: started.id });

      const revision = await this.loadRevisionContent(claimed.courseId, claimed.syllabusRevisionId);
      const blueprint = revision.versionBlueprints.find((entry) => entry.id === claimed.blueprintId);
      if (blueprint === undefined) throw new AuthoringError(404, "VERSION_NOT_FOUND", `当前大纲中不存在版本 ${claimed.blueprintId}`);

      // Task 5（spec §11.5/§13.5）：正式快照必须绑定已批准 Contract——
      // ① 当前修订无 contractRevisionId（shim/历史课程未走 approve）→ 拒绝，不伪造绑定；
      // ② 大纲绑定的 revision 已不是 ContractStore current（用户已批准更新版本）→ 拒绝，
      //    新 Version 只能绑定当前 ApprovedContract（旧快照保留旧绑定的不可变历史）。
      if (revision.contractRevisionId === undefined) {
        throw new AuthoringError(
          409,
          "CONTRACT_NOT_APPROVED",
          "当前大纲修订未绑定已批准的课程设计（Contract）；请先完成 Contract 生成与确认，再从新大纲生成版本"
        );
      }
      const currentContract = await this.deps.contractStore.readCurrentRevision(claimed.courseId);
      if (currentContract === null || currentContract.manifest.contractRevisionId !== revision.contractRevisionId) {
        throw new AuthoringError(
          409,
          "CONTRACT_NOT_APPROVED",
          "大纲绑定的课程设计已不是当前生效版本；请从新 Contract 重新生成大纲后再生成版本"
        );
      }
      const contractRevisionId = revision.contractRevisionId;

      if (this.deps.generator === null) throw new AuthoringError(503, "AI_UNAVAILABLE", "未配置 AI provider");
      const context: VersionGenerationContext = {
        blueprint,
        teachingNorms: revision.teachingNorms,
        learningDesign: revision.teachingNorms.learningDesign,
        contractRevisionId,
        previousSummaries: await this.collectPreviousSummaries(claimed.courseId, claimed.syllabusRevisionId, revision.versionBlueprints, claimed.blueprintId)
      };
      const payload = await this.deps.generator.generate(context);

      const gate = runQualityGate({
        content: payload.content,
        questions: payload.questions,
        blueprint,
        teachingNorms: revision.teachingNorms,
        learningDesign: revision.teachingNorms.learningDesign,
        summaryForNextVersion: payload.summaryForNextVersion,
        bannedTerms: Object.values(blueprint.boundaries).flat()
      });
      if (!gate.ok) throw new AuthoringError(502, gate.errorCode, gate.issues.join("; "));

      // ---- 语义审查 seam（spec §8.3）：未配置 = 确定性门独立生效，显式可观测，绝不假装完成语义审查 ----
      if (this.deps.reviewer) {
        const review = await this.deps.reviewer.review({
          learningDesign: revision.teachingNorms.learningDesign,
          blueprints: revision.versionBlueprints,
          content: payload.content,
          questions: payload.questions
        });
        if (!review.pass) throw new AuthoringError(502, "QUALITY_GATE_FAILED", review.issues.join("; "));
      }

      // ---- 最终提交：课程级锁内重核 current 指针（spec §9.2，杜绝迟到提交）----
      const manifest: VersionSnapshotManifest | null = await this.deps.lock.withLock(claimed.courseId, async () => {
        const pointer = await this.deps.syllabus.readCurrentPointer(claimed.courseId);
        if (pointer.syllabusRevisionId !== claimed.syllabusRevisionId) {
          return null; // 大纲已变 → 不落盘，Job failed(SYLLABUS_CHANGED)
        }
        return this.deps.versions.writeSnapshotPackage({
          courseId: claimed.courseId,
          syllabusRevisionId: claimed.syllabusRevisionId,
          blueprintId: claimed.blueprintId,
          content: gate.content,
          questions: gate.questions,
          attempt: { attemptNo: attempt.attemptNo, eventId: started!.id, key: attempt.key, requestHash: attempt.requestHash },
          generatorStrategy: this.deps.strategyName,
          validation: { status: "valid", gateVersion: gate.gateVersion, checkedAt: gate.checkedAt },
          summaryForNextVersion: payload.summaryForNextVersion,
          tempKey: started!.id,
          contractRevisionId,
          // §13.6：快照自包含语言风格（存量快照无字段 → 判定时回退简体中文）
          languageStyle: revision.teachingNorms.languageStyle
        });
      });
      if (manifest === null) {
        await this.closeAttempt(started, "aborted");
        await this.deps.jobs.markFailed(jobId, { attemptNo: attempt.attemptNo, errorCode: "SYLLABUS_CHANGED" });
        return;
      }

      await this.deps.events.appendTerminal(started, "completed", { snapshotId: manifest.metadata.snapshotId });
      await this.deps.jobs.markSucceeded(jobId, { attemptNo: attempt.attemptNo, snapshotId: manifest.metadata.snapshotId });
    } catch (error) {
      // 失败根因落服务端日志（jobs 只存 errorCode；质量门 issues / 网关消息在此不丢失）。
      console.error(
        "[generation] attempt error:",
        error instanceof Error ? `${(error as { code?: string }).code ?? ""} ${error.message}`.trim() : String(error)
      );
      const current = await this.deps.jobs.get(jobId).catch(() => null);
      if (current !== null && current.status === "running") {
        const fallback = this.mapExecutionError(error);
        await this.reconcileRunningJob(current, fallback).catch(() => {});
      }
    }
  }

  private mapExecutionError(error: unknown): string {
    if (error instanceof AuthoringError) return error.code;
    if (error instanceof AIGatewayError) {
      return error.reason === "INVALID_RESPONSE" ? "SCHEMA_FAILED" : "AI_UNAVAILABLE";
    }
    // 未知异常一律归入 AI_UNAVAILABLE 会吞掉真实根因（如真实内容触发的 TypeError）；
    // 落一条服务端日志保持可诊断，不改变对外 errorCode 语义。
    console.error("[generation] attempt failed with unmapped error:", error);
    return "AI_UNAVAILABLE";
  }

  /** 终态事件只写一次（幂等：已闭合的 started 不重复写）。 */
  private async closeAttempt(started: IdempotencyEvent, phase: "completed" | "aborted", result?: unknown): Promise<void> {
    const fresh = (await this.deps.events.readAll()).find((event) => event.id === started.id) ?? started;
    if (fresh.phase === "started") await this.deps.events.appendTerminal(fresh, phase, result);
  }

  /**
   * running Job 的对账（spec §9.5；启动恢复与执行异常共用）：
   * 快照已提交且 manifest 身份（attemptNo/eventId/key/requestHash）与最后 attempt 全同、
   * content/questions 实际字节 sha 通过 → 补 completed + succeeded；
   * 损坏/身份不符 → 隔离 + recovery-required；未提交 → aborted + failed(retryable)。
   */
  private async reconcileRunningJob(job: GenerationJobRecord, fallbackErrorCode: string): Promise<ReconcileOutcome> {
    const attempt = lastAttempt(job);
    const snapshots = await this.deps.versions.listSnapshots(job.courseId, job.syllabusRevisionId, job.blueprintId);
    const startedEvent = (await this.deps.events.readAll()).find((event) => event.id === attempt.eventId) ?? null;

    if (snapshots.length > 0) {
      const snapshotId = snapshots[snapshots.length - 1];
      const snapshot = await this.deps.versions.readSnapshot(job.courseId, job.syllabusRevisionId, job.blueprintId, snapshotId);
      const contentSha = await this.deps.versions.fileSha256(job.courseId, job.syllabusRevisionId, job.blueprintId, snapshotId, "content");
      const questionsSha = await this.deps.versions.fileSha256(job.courseId, job.syllabusRevisionId, job.blueprintId, snapshotId, "questions");
      const committed =
        snapshot !== null &&
        snapshot.manifest.attempt.attemptNo === attempt.attemptNo &&
        snapshot.manifest.attempt.eventId === attempt.eventId &&
        snapshot.manifest.attempt.key === attempt.key &&
        snapshot.manifest.attempt.requestHash === attempt.requestHash &&
        contentSha === snapshot.manifest.contentSha256 &&
        questionsSha === snapshot.manifest.questionsSha256;

      if (committed && snapshot !== null) {
        if (startedEvent !== null) await this.closeAttempt(startedEvent, "completed", { snapshotId });
        const current = await this.deps.jobs.get(job.jobId);
        if (current !== null && current.status === "running") {
          await this.deps.jobs.markSucceeded(job.jobId, { attemptNo: attempt.attemptNo, snapshotId });
        }
        return "succeeded";
      }
      // 损坏/身份不符：隔离快照（保留证据），Job 落 recovery-required 终态（spec §9.5#4/#6）
      await this.deps.versions.quarantineSnapshot(job.courseId, job.syllabusRevisionId, job.blueprintId, snapshotId).catch(() => {});
      if (startedEvent !== null) await this.closeAttempt(startedEvent, "aborted");
      const current = await this.deps.jobs.get(job.jobId);
      if (current !== null && current.status === "running") {
        await this.deps.jobs.markRecoveryRequired(job.jobId, { attemptNo: attempt.attemptNo });
      }
      return "recovery-required";
    }

    // 无已提交状态：attempt aborted，Job 回落 failed(retryable)（spec §9.5#5）
    if (startedEvent !== null) await this.closeAttempt(startedEvent, "aborted");
    const current = await this.deps.jobs.get(job.jobId);
    if (current !== null && current.status === "running") {
      await this.deps.jobs.markFailed(job.jobId, { attemptNo: attempt.attemptNo, errorCode: fallbackErrorCode });
    }
    return "failed";
  }

  private async requireCurrentRevision(courseId: string): Promise<{
    pointer: SyllabusCurrentPointer;
    content: SyllabusRevisionContent;
    teachingNorms: TeachingNorms;
    blueprints: VersionBlueprint[];
  }> {
    const course = await this.deps.syllabus.readCourse(courseId);
    if (course === null) throw new AuthoringError(404, "COURSE_NOT_FOUND");
    const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
    if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) {
      throw new AuthoringError(404, "VERSION_NOT_FOUND", "课程尚无已激活大纲，没有可生成的版本");
    }
    const revision = await this.deps.syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
    if (revision === null) throw new AuthoringError(404, "COURSE_NOT_FOUND", "大纲指针悬空（完整性失败）");
    return { pointer, content: revision.content, teachingNorms: revision.content.teachingNorms, blueprints: revision.content.versionBlueprints };
  }

  private async loadRevisionContent(courseId: string, syllabusRevisionId: string): Promise<SyllabusRevisionContent> {
    const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
    if (pointer.revisionNumber === null) throw new AuthoringError(404, "COURSE_NOT_FOUND");
    const revision = await this.deps.syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
    if (revision === null) throw new AuthoringError(404, "COURSE_NOT_FOUND", "大纲修订不可读");
    return revision.content;
  }

  /** 更早版本快照摘要（spec §9.7）：同修订内 blueprint 顺序在目标之前的已留存摘要。 */
  private async collectPreviousSummaries(courseId: string, syllabusRevisionId: string, blueprints: VersionBlueprint[], targetBlueprintId: string): Promise<string[]> {
    const summaries: string[] = [];
    for (const blueprint of blueprints) {
      if (blueprint.id === targetBlueprintId) break;
      if (!(await this.deps.versions.hasSnapshotAt(courseId, syllabusRevisionId, blueprint.id))) continue;
      const snapshots = await this.deps.versions.listSnapshots(courseId, syllabusRevisionId, blueprint.id);
      const snapshotId = snapshots[snapshots.length - 1];
      if (snapshotId === undefined) continue;
      const snapshot = await this.deps.versions.readSnapshot(courseId, syllabusRevisionId, blueprint.id, snapshotId);
      if (snapshot !== null) summaries.push(snapshot.manifest.metadata.summaryForNextVersion);
    }
    return summaries;
  }

  /** 启动恢复（spec §9.5；在 app 启动序列中于 authoring/syllabus recovery 之后执行）。 */
  async startupGenerationRecovery(): Promise<{ resumed: number; reconciled: number; failed: number; recoveryRequired: number }> {
    const stats = { resumed: 0, reconciled: 0, failed: 0, recoveryRequired: 0 };
    for (const courseId of await this.deps.syllabus.listCourseIds()) {
      await this.deps.versions.cleanupTempDirs(courseId).catch(() => {});
    }
    for (const job of await this.deps.jobs.listAll()) {
      if (job.status === "queued") {
        stats.resumed += 1;
        void this.executeAttempt(job.jobId);
      } else if (job.status === "running") {
        const outcome = await this.reconcileRunningJob(job, "AI_UNAVAILABLE").catch(() => "failed" as const);
        if (outcome === "succeeded") stats.reconciled += 1;
        else if (outcome === "recovery-required") stats.recoveryRequired += 1;
        else stats.failed += 1;
      }
    }
    return stats;
  }
}
