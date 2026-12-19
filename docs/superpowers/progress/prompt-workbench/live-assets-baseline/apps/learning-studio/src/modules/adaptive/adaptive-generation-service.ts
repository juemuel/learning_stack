import { randomUUID } from "node:crypto";
import type { ActivitySnapshot, AdaptiveJobStatus, RunIdentity, VersionLearningRun, VersionTeachingPlan } from "../../shared/adaptive-contracts.js";
import { validateSnapshotConsistency } from "../../shared/version-contracts.js";
import { sanitizeQuestion, judgeAnswer } from "../../shared/question-judging.js";
import { runtimeModeOf } from "../../shared/adaptive-contracts.js";
import { AIGatewayError } from "../ai/ai-gateway.js";
import { AuthoringError } from "../authoring/errors.js";
import { sha256Hex } from "../authoring/fs-utils.js";
import type { CourseLock } from "../authoring/course-lock.js";
import type { LearningStore } from "../learning/learning-store.js";
import type { ContractStore } from "../syllabus/contract-store.js";
import type { SyllabusStore } from "../syllabus/syllabus-store.js";
import type { AdaptiveStore } from "./adaptive-store.js";
import type { AdaptiveGenerationStrategy, ActivityContext, PlanContext } from "./adaptive-generator.js";
import type { AdaptiveJob, FrozenJobInput } from "./adaptive-server-contracts.js";
import { loadCounts, loadMaxima, remainingLoadBudget, validateActivity, validatePlan, type SemanticReviewer } from "./adaptive-quality-gate.js";

export interface JobSummary {
  status: AdaptiveJobStatus;
  jobId?: string;
  slotId?: string;
  errorCode?: string;
}
export interface RecoveryStats { reconciled: number; resumed: number; failed: number; recoveryRequired: number; }
export interface AdaptiveGenerationServiceDeps {
  store: AdaptiveStore;
  syllabus: SyllabusStore;
  contractStore: ContractStore;
  learning: LearningStore;
  lock: CourseLock;
  generator: AdaptiveGenerationStrategy | null;
  strategyName: string;
  semanticReviewer?: SemanticReviewer | null;
  /** Fault seam at durable publication boundaries; no generated sample fallback. */
  crashPoint?: (point: string) => void | Promise<void>;
}
const newId = (prefix: string) => prefix + "-" + randomUUID().replaceAll("-", "").slice(0, 16);
const hash = (value: unknown) => sha256Hex(Buffer.from(JSON.stringify(value)));
function summary(job: AdaptiveJob): JobSummary {
  return { status: job.status, jobId: job.jobId, ...(job.slotId ? { slotId: job.slotId } : {}), ...(job.errorCode ? { errorCode: job.errorCode } : {}) };
}
export class AdaptiveGenerationService {
  private readonly executing = new Map<string, Promise<void>>();
  constructor(readonly deps: AdaptiveGenerationServiceDeps) {}

  /** Called by syllabus activation while holding the shared course lock. */
  async prepareLocked(identity: RunIdentity): Promise<void> {
    const resolved = await this.earliestIdentity(identity.courseId, identity.syllabusRevisionId);
    if (resolved) await this.deps.store.ensurePending(resolved);
  }
  async afterCommitted(identity: RunIdentity): Promise<JobSummary> {
    const run = await this.deps.lock.withLock(identity.courseId, async () => {
      const resolved = await this.earliestIdentity(identity.courseId, identity.syllabusRevisionId);
      return resolved ? (await this.deps.store.ensurePending(resolved)).run : null;
    });
    return run ? this.scheduleBootstrap(run.runId) : { status: "not-started" };
  }
  private async earliestIdentity(courseId: string, revisionId: string): Promise<RunIdentity | null> {
    const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
    if (pointer.syllabusRevisionId !== revisionId || pointer.revisionNumber === null) return null;
    const revision = await this.deps.syllabus.readRevision(courseId, "rev-" + pointer.revisionNumber);
    if (!revision || revision.manifest.syllabusRevisionId !== revisionId
      || runtimeModeOf(revision.content) !== "adaptive-activity") return null;
    const progress = await this.deps.learning.readProgress(courseId);
    const completed = progress?.syllabusRevisionId === revisionId ? progress.completedBlueprintIds : [];
    const blueprint = revision.content.versionBlueprints.find(entry => !completed.includes(entry.id));
    return blueprint ? { courseId, syllabusRevisionId: revisionId, blueprintId: blueprint.id, learnerId: "default" } : null;
  }
  private async requireRun(runId: string): Promise<VersionLearningRun> {
    const run = await this.deps.store.readRun(runId);
    if (!run) throw new AuthoringError(404, "SESSION_NOT_FOUND");
    return run;
  }
  private async planContext(run: VersionLearningRun): Promise<PlanContext> {
    const pointer = await this.deps.syllabus.readCurrentPointer(run.courseId);
    if (pointer.syllabusRevisionId !== run.syllabusRevisionId || pointer.revisionNumber === null) throw new AuthoringError(409, "SYLLABUS_CHANGED");
    const revision = await this.deps.syllabus.readRevision(run.courseId, "rev-" + pointer.revisionNumber);
    if (!revision || revision.manifest.syllabusRevisionId !== run.syllabusRevisionId
      || runtimeModeOf(revision.content) !== "adaptive-activity") throw new AuthoringError(409, "SYLLABUS_CHANGED");
    const blueprint = revision.content.versionBlueprints.find(entry => entry.id === run.blueprintId);
    if (!blueprint) throw new AuthoringError(404, "VERSION_NOT_FOUND");
    const contract = revision.content.contractRevisionId
      ? await this.deps.contractStore.readByContractRevisionId(run.courseId, revision.content.contractRevisionId)
      : null;
    if (!contract || contract.manifest.contractRevisionId !== revision.content.contractRevisionId) throw new AuthoringError(409, "CONTRACT_NOT_APPROVED");
    const previousSummaries: string[] = [];
    const earlierIds = revision.content.versionBlueprints.slice(0, revision.content.versionBlueprints.indexOf(blueprint)).map(entry => entry.id);
    const completedRuns = (await this.deps.store.listRuns()).filter(previous =>
      previous.courseId === run.courseId && previous.syllabusRevisionId === run.syllabusRevisionId && previous.state === "completed"
    );
    for (const blueprintId of earlierIds) {
      const previous = completedRuns.find(candidate => candidate.blueprintId === blueprintId);
      if (!previous) continue;
      if (!previous.completionArchiveId) throw new Error("completed teaching archive missing");
      const archive = await this.deps.store.readArchive(previous.runId, previous.completionArchiveId);
      if (!archive) throw new Error("completed teaching archive missing");
      for (const ref of archive.activityRefs) {
        const snapshot = await this.deps.store.readActivity(previous.runId, ref.activitySnapshotId);
        if (!snapshot || snapshot.slotId !== ref.slotId || snapshot.provenance.jobId !== ref.jobId || snapshot.provenance.inputHash !== ref.inputHash) throw new Error("archived teaching summary mismatch");
        previousSummaries.push(snapshot.teachingSummary);
      }
    }
    return {
      identity: {
        courseId: run.courseId,
        syllabusRevisionId: run.syllabusRevisionId,
        blueprintId: run.blueprintId,
        learnerId: run.learnerId
      },
      blueprint,
      contractRevisionId: contract.manifest.contractRevisionId,
      teachingNorms: revision.content.teachingNorms,
      learningDesign: contract.content.contract,
      previousSummaries
    };
  }
  private async published(run: VersionLearningRun): Promise<ActivitySnapshot[]> {
    return Promise.all(run.activityRefs.map(async ref => {
      const snapshot = await this.deps.store.readActivity(run.runId, ref.activitySnapshotId);
      if (!snapshot || snapshot.slotId !== ref.slotId || snapshot.provenance.jobId !== ref.jobId || snapshot.provenance.inputHash !== ref.inputHash) throw new Error("published activity reference mismatch");
      return snapshot;
    }));
  }
  private async assertLive(run: VersionLearningRun, input: FrozenJobInput): Promise<void> {
    if (run.state !== "pending" && run.state !== "active") throw new AuthoringError(409, "SYLLABUS_CHANGED");
    const current = await this.planContext(run);
    if (current.contractRevisionId !== input.context.contractRevisionId) throw new AuthoringError(409, "CONTRACT_NOT_APPROVED");
    if (hash(run.activityRefs.map(ref => ref.activitySnapshotId)) !== hash(input.prerequisiteRefs)) throw new AuthoringError(409, "SYLLABUS_CHANGED");
    if (input.kind === "activity") {
      const session = await this.deps.store.readSession(run.sessionId);
      const predecessors = input.context.plan.slots.slice(0, input.context.slot.order);
      if (!session || predecessors.some(slot => !session.activityProgress.some(entry => entry.activityId === slot.slotId && entry.state === "completed"))) throw new AuthoringError(409, "VERSION_INCOMPLETE");
      const plan = await this.deps.store.readPlan(run.runId);
      if (!plan || hash(plan) !== hash(input.context.plan)) throw new Error("frozen plan changed");
    }
  }
  async scheduleBootstrap(runId: string): Promise<JobSummary> {
    const run = await this.requireRun(runId);
    const job = await this.deps.lock.withLock(run.courseId, async () => {
      const current = await this.requireRun(runId);
      if (current.planId === null) {
        return this.allocate(current, { kind: "plan", context: await this.planContext(current), prerequisiteRefs: [] }, null);
      }
      const existingFirst = (await this.deps.store.listJobs(runId)).find(entry => entry.kind === "activity" && entry.slotId === current.activityRefs[0]?.slotId);
      if (existingFirst) return existingFirst;
      const plan = await this.deps.store.readPlan(runId);
      if (!plan) throw new Error("frozen plan missing");
      const first = plan.slots[0]!;
      const existing = (await this.deps.store.listJobs(runId)).find(entry => entry.kind === "activity" && entry.slotId === first.slotId);
      if (existing) return existing;
      const input = await this.activityInput(current, plan, first.slotId);
      return this.allocate(current, input, first.slotId);
    });
    if (job.status === "queued") this.launch(job.jobId);
    return summary(job);
  }
  async scheduleNext(runId: string): Promise<JobSummary> {
    const run = await this.requireRun(runId);
    const job = await this.deps.lock.withLock(run.courseId, async () => {
      const current = await this.requireRun(runId);
      const plan = await this.deps.store.readPlan(runId);
      if (!plan || current.planId !== plan.planId) throw new AuthoringError(409, "VERSION_INCOMPLETE");
      const next = plan.slots[current.activityRefs.length];
      if (!next) return null;
      const input = await this.activityInput(current, plan, next.slotId);
      return this.allocate(current, input, next.slotId);
    });
    if (!job) return { status: "succeeded" };
    if (job.status === "queued") this.launch(job.jobId);
    return summary(job);
  }
  private async activityInput(run: VersionLearningRun, plan: VersionTeachingPlan, slotId: string): Promise<Extract<FrozenJobInput, { kind: "activity" }>> {
    const base = await this.planContext(run);
    const snapshots = await this.published(run);
    const session = await this.deps.store.readSession(run.sessionId);
    if (!session) throw new Error("session missing");
    const evidence: ActivityContext["evidence"] = [];
    for (const attempt of session.attempts) {
      const record = await this.deps.store.readEvidence(run.runId, attempt.evidenceId);
      if (!record || record.attemptId !== attempt.attemptId || record.activitySnapshotId !== attempt.activitySnapshotId || record.result !== attempt.result || record.submittedAt !== attempt.submittedAt || record.activityId !== attempt.activityId || record.bindingId !== attempt.bindingId || record.questionId !== attempt.questionId || !snapshots.some(snapshot => snapshot.activitySnapshotId === record.activitySnapshotId)) throw new Error("committed attempt evidence missing or mismatched");
      const snapshot = snapshots.find(entry => entry.activitySnapshotId === record.activitySnapshotId)!;
      const question = snapshot.questions.find(entry => entry.id === record.questionId);
      const binding = snapshot.activity.questionBindings.find(entry => entry.bindingId === record.bindingId && entry.questionId === record.questionId);
      if (record.runId !== run.runId || record.sessionId !== session.sessionId || snapshot.activity.id !== record.activityId || !question || !binding) throw new Error("evidence question source missing or mismatched");
      const choiceAnswerValid = question.type === "single-choice"
        ? typeof record.answer === "string" && question.choices.some(choice => choice.id === record.answer)
        : question.type === "multiple-choice"
          ? Array.isArray(record.answer) && record.answer.every(id => question.choices.some(choice => choice.id === id))
          : typeof record.answer === "string";
      if (!choiceAnswerValid || judgeAnswer(question, record.answer) !== record.result) throw new Error("evidence answer source mismatched");
      evidence.push({ ...record, question: sanitizeQuestion(question) });
    }
    const slot = plan.slots.find(entry => entry.slotId === slotId)!;
    const input: Extract<FrozenJobInput, { kind: "activity" }> = {
      kind: "activity",
      prerequisiteRefs: run.activityRefs.map(ref => ref.activitySnapshotId),
      context: {
        ...base,
        runId: run.runId,
        plan,
        slot,
        history: snapshots.map(snapshot => ({
          source: {
            kind: "activity-snapshot",
            runId: run.runId,
            activitySnapshotId: snapshot.activitySnapshotId
          },
          summary: snapshot.teachingSummary,
          coveredGoals: snapshot.coveredGoals
        })),
        evidence,
        evidenceState: evidence.length ? "known" : "unknown",
        remainingLoadBudget: remainingLoadBudget(base, snapshots, plan.slots.length - slot.order - 1)
      }
    };
    await this.assertLive(run, input);
    return input;
  }
  private async allocate(run: VersionLearningRun, input: FrozenJobInput, slotId: string | null): Promise<AdaptiveJob> {
    const inputHash = hash(input);
    const existing = (await this.deps.store.listJobs(run.runId)).find(job => job.kind === input.kind && job.slotId === slotId);
    if (existing) {
      if (existing.inputHash !== inputHash) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "Frozen generation input changed; retry the existing job");
      return existing;
    }
    await this.assertLive(run, input);
    const job: AdaptiveJob = {
      jobId: newId("adapt-job"),
      identity: input.context.identity,
      runId: run.runId,
      kind: input.kind,
      slotId,
      inputHash,
      status: "queued",
      attemptNo: 1,
      candidateSnapshotId: input.kind === "activity" ? newId("act-snap") : null,
      candidatePlanId: input.kind === "plan" ? newId("plan") : null,
      errorCode: null,
      retryKeys: [],
      createdAt: new Date().toISOString()
    };
    await this.deps.store.writeInput(job, input);
    await this.deps.crashPoint?.("input-written");
    await this.deps.store.saveJob(job);
    await this.deps.crashPoint?.("job-written");
    return job;
  }
  private launch(jobId: string): void {
    void this.executeAttempt(jobId).catch(() => { /* IO failure leaves durable job for startup reconciliation. */ });
  }
  async executeAttempt(jobId: string): Promise<void> {
    const running = this.executing.get(jobId);
    if (running) return running;
    const execution = this.execute(jobId);
    this.executing.set(jobId, execution);
    try { await execution; }
    finally { this.executing.delete(jobId); }
  }
  private async execute(jobId: string): Promise<void> {
    const initial = await this.deps.store.readJob(jobId);
    if (!initial) return;
    const claimed = await this.deps.lock.withLock(initial.identity.courseId, async () => {
      const current = await this.deps.store.readJob(jobId);
      if (!current || current.status !== "queued") return null;
      let input: FrozenJobInput;
      try {
        input = await this.deps.store.readInput(jobId);
        await this.assertLive(await this.requireRun(current.runId), input);
      } catch (error) {
        if (error instanceof AuthoringError) {
          await this.deps.store.saveJob({ ...current, status: "failed", errorCode: error.code });
        } else {
          await this.markRecoveryRequiredLocked(current);
        }
        return null;
      }
      const job = { ...current, status: "running" as const, errorCode: null };
      await this.deps.store.saveJob(job);
      return { job, input };
    });
    if (!claimed) return;
    const { job, input } = claimed;
    const attemptStartedAt = Date.now();
    try {
      if (!this.deps.generator) throw new AIGatewayError("REQUEST_FAILED", "AI_UNAVAILABLE");
      const generator = this.deps.generator.withCaptureRaw?.((raw, metadata) => this.deps.store.captureRaw(jobId, job.attemptNo, raw, metadata !== undefined ? { ...metadata, inputHash: job.inputHash } : undefined), changes => this.deps.store.captureNormalization(jobId, job!.attemptNo, changes)) ?? this.deps.generator;
      if (input.kind === "plan") {
        const output = await generator.plan(structuredClone(input.context));
        const gate = validatePlan(input.context, output);
        if (!gate.ok) throw new Error(gate.errorCode);
        const plan: VersionTeachingPlan = { ...gate.value, identity: job.identity, planId: job.candidatePlanId!, inputHash: job.inputHash, generatedAt: new Date().toISOString() };
        await this.deps.lock.withLock(job.identity.courseId, async () => {
          const run = await this.requireRun(job!.runId);
          await this.assertLive(run, input);
          await this.deps.store.writePlan(run.runId, plan);
          await this.deps.crashPoint?.("plan-candidate");
          await this.deps.store.saveRun({ ...run, planId: plan.planId });
          await this.deps.crashPoint?.("plan-ref");
          await this.deps.store.saveJob({ ...job!, status: "succeeded", errorCode: null });
          await this.deps.crashPoint?.("plan-succeeded");
        });
        await this.scheduleBootstrap(job.runId);
      } else {
        const output = await generator.generateActivity(structuredClone(input.context));
        const snapshots = await this.published(await this.requireRun(job.runId));
        const gate = await validateActivity(input.context, output, { published: snapshots, semanticReviewer: this.deps.semanticReviewer });
        if (!gate.ok) throw new Error(gate.errorCode);
        const snapshot: ActivitySnapshot = {
          ...gate.value,
          identity: job.identity,
          runId: job.runId,
          planId: input.context.plan.planId,
          slotId: job.slotId!,
          activitySnapshotId: job.candidateSnapshotId!,
          provenance: {
            jobId,
            inputHash: job.inputHash,
            strategy: this.deps.strategyName,
            generatedAt: new Date().toISOString(),
            validation: {
              gateVersion: gate.gateVersion,
              structural: "passed",
              semantic: gate.semantic,
              checkedAt: gate.checkedAt
            }
          }
        };
        await this.deps.lock.withLock(job.identity.courseId, async () => {
          const run = await this.requireRun(job!.runId);
          await this.assertLive(run, input);
          await this.deps.store.writeActivityCandidate(snapshot);
          await this.deps.crashPoint?.("activity-candidate");
          await this.commitActivity(run, job!, snapshot);
          await this.deps.crashPoint?.("activity-ref");
          await this.deps.store.saveJob({ ...job!, status: "succeeded", errorCode: null });
          await this.deps.crashPoint?.("activity-succeeded");
        });
      }
    } catch (error) {
      // Private diagnostics are best effort; persistence failure must not leave a running job.
      await this.deps.store.captureFailure(jobId, job.attemptNo, error, Date.now() - attemptStartedAt).catch(() => {});
      let errorCode = "GENERATION_FAILED";
      if (error instanceof AuthoringError) errorCode = error.code;
      else if (error instanceof AIGatewayError) errorCode = error.reason === "INVALID_RESPONSE" ? "SCHEMA_FAILED" : "AI_UNAVAILABLE";
      else if (error instanceof Error && ["SCHEMA_FAILED", "QUALITY_GATE_FAILED", "RAW_RESPONSE_TOO_LARGE"].includes(error.message)) errorCode = error.message;
      await this.deps.lock.withLock(job.identity.courseId, async () => {
        const current = await this.deps.store.readJob(jobId);
        if (current?.status === "running") await this.deps.store.saveJob({ ...current, status: "failed", errorCode });
      });
    }
  }
  private async commitActivity(run: VersionLearningRun, job: AdaptiveJob, snapshot: ActivitySnapshot): Promise<void> {
    const ref = {
      slotId: snapshot.slotId,
      activitySnapshotId: snapshot.activitySnapshotId,
      inputHash: job.inputHash,
      jobId: job.jobId
    };
    await this.deps.store.saveRun({ ...run, activityRefs: [...run.activityRefs, ref] });
  }
  async retry(jobId: string, key: string): Promise<JobSummary> {
    if (!key || key.length > 128) throw new AuthoringError(400, "INVALID_DRAFT");
    const existing = await this.deps.store.readJob(jobId);
    if (!existing) throw new AuthoringError(404, "JOB_NOT_FOUND");
    const job = await this.deps.lock.withLock(existing.identity.courseId, async () => {
      const current = (await this.deps.store.readJob(jobId))!;
      const run = await this.requireRun(current.runId);
      if (current.status === "recovery-required" || run.state === "recovery-required") {
        throw new AuthoringError(409, "RECOVERY_REQUIRED");
      }
      if (current.retryKeys.includes(key) || current.status !== "failed") return current;
      let input: FrozenJobInput;
      try {
        if (await this.reconcile(current)) return (await this.deps.store.readJob(jobId))!;
        input = await this.deps.store.readInput(jobId);
      } catch {
        await this.markRecoveryRequiredLocked(current);
        throw new AuthoringError(409, "RECOVERY_REQUIRED");
      }
      await this.assertLive(await this.requireRun(current.runId), input);
      const next: AdaptiveJob = { ...current, status: "queued", errorCode: null, attemptNo: current.attemptNo + 1, retryKeys: [...current.retryKeys, key] };
      await this.deps.store.saveJob(next);
      return next;
    });
    if (job.status === "queued") this.launch(jobId);
    if (job.kind === "plan" && job.status === "succeeded") void this.scheduleBootstrap(job.runId).catch(() => {});
    return summary(job);
  }
  async statusForRun(runId: string): Promise<JobSummary> {
    const jobs = await this.deps.store.listJobs(runId);
    const job = jobs[jobs.length - 1];
    return job ? summary(job) : { status: "not-started" };
  }
  async startupRecovery(): Promise<RecoveryStats> {
    const stats: RecoveryStats = { reconciled: 0, resumed: 0, failed: 0, recoveryRequired: 0 };
    for (const run of await this.deps.store.listRuns()) {
      for (const job of await this.deps.store.listJobs(run.runId)) {
        if (this.executing.has(job.jobId)) continue;
        try {
          const reconciled = await this.deps.lock.withLock(run.courseId, () => this.reconcile(job));
          if (reconciled) stats.reconciled++;
          else if (job.status === "queued") {
            stats.resumed++;
            this.launch(job.jobId);
          }
          else if (job.status === "running") stats.failed++;
        } catch {
          await this.deps.lock.withLock(run.courseId, () => this.markRecoveryRequiredLocked(job));
          stats.recoveryRequired++;
        }
      }
    }
    // Compensate a committed activation whose pending allocation/job scheduling was interrupted.
    for (const courseId of await this.deps.syllabus.listCourseIds()) {
      const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
      if (!pointer.syllabusRevisionId) continue;
      const identity = await this.earliestIdentity(courseId, pointer.syllabusRevisionId);
      if (!identity) continue;
      const run = await this.deps.lock.withLock(courseId, async () => (await this.deps.store.ensurePending(identity)).run);
      if (run.state === "pending" || run.state === "active") await this.scheduleBootstrap(run.runId).catch(() => {});
    }
    return stats;
  }
  private async markRecoveryRequiredLocked(job: AdaptiveJob): Promise<void> {
    await this.deps.store.saveJob({ ...job, status: "recovery-required", errorCode: "RECOVERY_REQUIRED" });
    const run = await this.requireRun(job.runId);
    await this.deps.store.saveRun({ ...run, state: "recovery-required" });
  }
  private async reconcile(job: AdaptiveJob): Promise<boolean> {
    const input = await this.deps.store.readInput(job.jobId);
    let run = await this.requireRun(job.runId);
    if (input.kind === "plan") {
      if (!job.candidatePlanId) throw new Error("plan candidate identity missing");
      const plan = await this.deps.store.readPlan(job.runId);
      if (plan) {
        if (plan.planId !== job.candidatePlanId || plan.inputHash !== job.inputHash || !validatePlan(input.context, { slots: plan.slots, requiredCoverage: plan.requiredCoverage }).ok) throw new Error("plan candidate mismatch");
        if (run.planId === null) {
          await this.assertLive(run, input);
          await this.deps.store.saveRun({ ...run, planId: plan.planId });
        }
        else if (run.planId !== plan.planId) throw new Error("committed plan mismatch");
        await this.deps.store.saveJob({ ...job, status: "succeeded", errorCode: null });
        return true;
      }
      if (run.planId !== null || job.status === "succeeded") throw new Error("committed plan missing");
    } else {
      if (!job.candidateSnapshotId) throw new Error("candidate identity missing");
      const candidate = await this.deps.store.readActivity(job.runId, job.candidateSnapshotId);
      const ref = run.activityRefs.find(entry => entry.jobId === job.jobId);
      if (candidate) {
        if (candidate.provenance.jobId !== job.jobId || candidate.provenance.inputHash !== job.inputHash || candidate.slotId !== job.slotId || candidate.planId !== input.context.plan.planId) throw new Error("candidate identity mismatch");
        if (ref && (ref.activitySnapshotId !== candidate.activitySnapshotId || ref.inputHash !== job.inputHash || ref.slotId !== job.slotId)) throw new Error("committed reference mismatch");
        const published = await this.published(run);
        if (input.prerequisiteRefs.length !== input.context.slot.order) throw new Error("frozen prerequisite count mismatch");
        const predecessors = input.prerequisiteRefs.map((snapshotId, index) => {
          const snapshot = published[index];
          if (!snapshot || snapshot.activitySnapshotId !== snapshotId || snapshot.slotId !== input.context.plan.slots[index]?.slotId) throw new Error("frozen prerequisite reference mismatch");
          return snapshot;
        });
        // Replay this candidate's original publication boundary. Later refs consume reserved capacity,
        // so they must not also be deducted from its frozen per-slot budget.
        const gate = await validateActivity(input.context, { activity: candidate.activity, questions: candidate.questions, coveredGoals: candidate.coveredGoals, teachingSummary: candidate.teachingSummary }, { published: predecessors });
        if (!gate.ok) throw new Error("candidate validation failed");
        // Preserve whole-run identity/collision and total-load checks, including later published refs.
        const allSnapshots = ref ? published : [...published, candidate];
        const issues = validateSnapshotConsistency({ content: { activities: allSnapshots.map(snapshot => snapshot.activity) }, questions: { questions: allSnapshots.flatMap(snapshot => snapshot.questions) } });
        const blockIds = allSnapshots.flatMap(snapshot => snapshot.activity.contentBlocks.map(block => block.blockId));
        if (new Set(blockIds).size !== blockIds.length) issues.push("same-run duplicate blockId");
        const counts = loadCounts(allSnapshots);
        for (const [metric, maximum] of Object.entries(loadMaxima(input.context.learningDesign.contentPolicy.loadRules))) {
          if (maximum !== null && (counts[metric] ?? 0) > maximum) issues.push("cumulative load exceeded: " + metric);
        }
        if (issues.length) throw new Error("published run validation failed");
        if (!ref) {
          await this.assertLive(run, input);
          await this.commitActivity(run, job, candidate);
        }
        await this.deps.store.saveJob({ ...job, status: "succeeded", errorCode: null });
        return true;
      }
      if (ref || job.status === "succeeded") throw new Error("committed candidate missing");
    }
    if (job.status === "running") await this.deps.store.saveJob({ ...job, status: "failed", errorCode: "INTERRUPTED" });
    return false;
  }
}
