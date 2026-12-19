import { createHash, randomUUID } from "node:crypto";
import type { ActivitySnapshot, AdaptiveAttemptRecord } from "../../shared/adaptive-contracts.js";
import type { Question } from "../../shared/version-contracts.js";
import { judgeAnswer } from "../../shared/question-judging.js";
import type { AttemptOutcome, CompleteActivityResult, CompleteVersionResult } from "../learning/learning-service.js";
import type { JobSummary } from "./adaptive-generation-service.js";
import { AdaptiveIntentStore, type AttemptIntent, type CompletionIntent } from "./adaptive-intent-store.js";
import { loadCounts, loadMaxima } from "./adaptive-quality-gate.js";
import { ReviewSourceResolver } from "../review/source-resolver.js";
import { deriveAdaptiveReviewItems } from "../review/item-creation.js";
import type { ReviewStore } from "../review/review-store.js";
import { VersionStore } from "../generation/version-store.js";
import type { EvidenceRecord } from "./adaptive-server-contracts.js";
const newId = (prefix: string) => prefix + "-" + randomUUID().replaceAll("-", "").slice(0, 16);
const requestHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
import type { AdaptiveLearningView, AdaptiveSessionRecord, RunIdentity } from "../../shared/adaptive-contracts.js";
import { adaptiveSessionIdSchema, runtimeModeOf } from "../../shared/adaptive-contracts.js";
import { sanitizeQuestion } from "../../shared/question-judging.js";
import { AuthoringError } from "../authoring/errors.js";
import type { CourseLock } from "../authoring/course-lock.js";
import type { LearningStore } from "../learning/learning-store.js";
import type { SyllabusStore } from "../syllabus/syllabus-store.js";
import type { AdaptiveStore } from "./adaptive-store.js";
import type { AdaptiveGenerationService } from "./adaptive-generation-service.js";

export interface AdaptiveLearningServiceDeps {
  store: AdaptiveStore;
  syllabus: SyllabusStore;
  learning: LearningStore;
  lock: CourseLock;
  generation: AdaptiveGenerationService;
  intents?: AdaptiveIntentStore;
  review?: ReviewStore;
  resolver?: ReviewSourceResolver;
  crashPoint?: (point: "intent" | "evidence" | "attempt" | "progress" | "completion-intent" | "archive" | "session-close" | "run-close" | "completion-progress" | "marker" | "review" | "next-run") => void;
}
export interface AdaptiveStartResult {
  runtimeMode: "adaptive-activity";
  created: boolean;
  session: { sessionId: string; runId: string; runtimeMode: "adaptive-activity" };
}
export class AdaptiveLearningService {
  readonly intents: AdaptiveIntentStore;
  constructor(readonly deps: AdaptiveLearningServiceDeps) {
    this.intents = deps.intents ?? new AdaptiveIntentStore(deps.store);
  }

  /** Only completed, archived published sources; no allocation, replay or scheduling. */
  async getCompletedContent(identity: RunIdentity, completedAt: string | null): Promise<Pick<import("../../shared/api-contracts.js").CompletedVersionDetails, "activities" | "summary"> | null> {
    try {
      const run = await this.deps.store.findRun(identity);
      if (!run) return null;
      const matches = (value: RunIdentity) => value.courseId === identity.courseId && value.syllabusRevisionId === identity.syllabusRevisionId
        && value.blueprintId === identity.blueprintId && value.learnerId === identity.learnerId;
      // Legacy imports can have an unused pending run but no generated completion source.
      if (run.state === "pending" && !run.completionArchiveId && run.activityRefs.length === 0) return null;
      if ((await this.intents.listPendingCompletionIntents(run.sessionId)).length > 0) throw new Error("completion still pending");
      if (!matches(run) || run.state !== "completed" || !run.completionArchiveId || !run.planId) throw new Error("incomplete completed source");
      const session = await this.deps.store.readSession(run.sessionId);
      const archive = await this.deps.store.readArchive(run.runId, run.completionArchiveId);
      const plan = await this.deps.store.readPlan(run.runId);
      if (!session || !archive || !plan || !matches(session) || !matches(archive) || !matches(plan.identity)
        || session.sessionId !== run.sessionId || session.runId !== run.runId || archive.runId !== run.runId
        || archive.sessionId !== session.sessionId || archive.archiveId !== run.completionArchiveId
        || archive.planId !== run.planId || plan.planId !== run.planId || !session.endedAt
        || archive.endedAt !== session.endedAt || (completedAt !== null && session.endedAt !== completedAt)
        || JSON.stringify(archive.activityRefs) !== JSON.stringify(run.activityRefs)
        || JSON.stringify(archive.attemptIds) !== JSON.stringify(session.attempts.map(attempt => attempt.attemptId))
        || plan.slots.length !== run.activityRefs.length || plan.slots.length !== session.activityProgress.length
        || plan.slots.some((slot, index) => run.activityRefs[index]?.slotId !== slot.slotId
          || !session.activityProgress.some(entry => entry.activityId === slot.slotId && entry.state === "completed"))) throw new Error("completion identity mismatch");
      const snapshots = await Promise.all(run.activityRefs.map(ref => this.requireSource(session, ref.activitySnapshotId)));
      if (snapshots.some(snapshot => !matches(snapshot.identity) || snapshot.runId !== run.runId || snapshot.planId !== run.planId)
        || session.attempts.some(attempt => {
          const snapshot = snapshots.find(entry => entry.activitySnapshotId === attempt.activitySnapshotId);
          return attempt.runId !== run.runId || !snapshot || snapshot.activity.id !== attempt.activityId
            || !snapshot.activity.questionBindings.some(binding => binding.bindingId === attempt.bindingId && binding.questionId === attempt.questionId);
        })) throw new Error("completed activity source mismatch");
      return { activities: snapshots.map(({ activity: { id, title, purpose, contentBlocks } }) => ({ id, title, purpose, contentBlocks })),
        summary: snapshots.map(snapshot => snapshot.teachingSummary).join("\n\n") || null };
    } catch { throw new AuthoringError(409, "RECOVERY_REQUIRED"); }
  }
  async completeVersion(sessionId: string, key: string): Promise<CompleteVersionResult> {
    this.requireKey(key);
    const initial = await this.requireSession(sessionId);
    const intent = await this.deps.lock.withLock(initial.courseId, async () => {
      const session = await this.requireSession(sessionId);
      if (await this.intents.readAttemptByKey(sessionId, key)) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
      const saved = await this.intents.readCompletionByKey(sessionId, key)
        ?? (await this.intents.listPendingCompletionIntents(sessionId))[0];
      if (saved) {
        await this.replayCompletionIntentLocked(saved);
        return saved;
      }
      const run = (await this.deps.store.readRun(session.runId))!;
      if (run.state === "recovery-required") throw new AuthoringError(409, "RECOVERY_REQUIRED");
      if (session.endedAt || run.state === "completed" || run.state === "completing") {
        throw new AuthoringError(409, "SESSION_CONFLICT");
      }
      await this.assertCurrent(session);
      for (const pending of await this.intents.listPendingAttemptIntents(sessionId)) {
        await this.replayAttemptIntentLocked(pending);
      }
      const current = await this.requireSession(sessionId);
      const plan = await this.deps.store.readPlan(run.runId);
      if (!plan || plan.planId !== run.planId || plan.slots.length !== run.activityRefs.length
        || plan.slots.some(slot =>
          !current.activityProgress.some(entry => entry.activityId === slot.slotId && entry.state === "completed")
          || !run.activityRefs.some(ref => ref.slotId === slot.slotId))) {
        throw new AuthoringError(409, "VERSION_INCOMPLETE");
      }
      const snapshots = await Promise.all(plan.slots.map(slot => {
        const ref = run.activityRefs.find(entry => entry.slotId === slot.slotId)!;
        return this.requireSource(current, ref.activitySnapshotId);
      }));
      const coveredGoals = [...new Set(snapshots.flatMap(snapshot => snapshot.coveredGoals))];
      if (plan.requiredCoverage.some(goal => !coveredGoals.includes(goal))
        || snapshots.some((snapshot, index) =>
          plan.slots[index]!.requiredCoverage.some(goal => !snapshot.coveredGoals.includes(goal))
          || snapshot.coveredGoals.some(goal => !plan.slots[index]!.requiredCoverage.includes(goal)))) {
        throw new AuthoringError(409, "VERSION_INCOMPLETE");
      }
      const pointer = await this.deps.syllabus.readCurrentPointer(current.courseId);
      const revision = await this.deps.syllabus.readRevision(current.courseId, "rev-" + pointer.revisionNumber);
      const contract = revision?.content.contractRevisionId
        ? await this.deps.generation.deps.contractStore.readByContractRevisionId(current.courseId, revision.content.contractRevisionId)
        : null;
      if (!revision || revision.manifest.syllabusRevisionId !== current.syllabusRevisionId
        || !contract || contract.manifest.contractRevisionId !== revision.content.contractRevisionId) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      const policy = contract.content.contract.contentPolicy;
      const counts = loadCounts(snapshots);
      const text = JSON.stringify(snapshots.map(snapshot => snapshot.activity.contentBlocks)).toLowerCase();
      const required = [...policy.requiredSections, ...revision.content.teachingNorms.requiredContentSections, ...plan.slots.flatMap(slot => slot.requiredSections)];
      if (required.some(section => !text.includes(section.toLowerCase()))
        || Object.entries(loadMaxima(policy.loadRules)).some(([metric, maximum]) => maximum !== null && (counts[metric] ?? 0) > maximum)) {
        throw new AuthoringError(409, "VERSION_INCOMPLETE");
      }
      for (const attempt of current.attempts) {
        const snapshot = snapshots.find(entry => entry.activitySnapshotId === attempt.activitySnapshotId);
        if (!snapshot || attempt.runId !== run.runId || attempt.activityId !== snapshot.activity.id
          || !snapshot.activity.questionBindings.some(binding =>
            binding.bindingId === attempt.bindingId && binding.questionId === attempt.questionId)) {
          throw new AuthoringError(409, "RECOVERY_REQUIRED");
        }
      }
      const progress = await this.deps.learning.readProgress(current.courseId);
      const next = revision.content.versionBlueprints.find(blueprint => blueprint.id !== current.blueprintId && !progress?.completedBlueprintIds.includes(blueprint.id));
      const endedAt = new Date().toISOString();
      const prepared: CompletionIntent = {
        intentId: newId("intent"), sessionId, runId: run.runId, key,
        requestHash: requestHash({ operation: "complete-version", sessionId }),
        archive: { ...plan.identity, archiveId: newId("archive"), runId: run.runId, sessionId,
          planId: plan.planId, activityRefs: run.activityRefs, coveredGoals,
          attemptIds: current.attempts.map(attempt => attempt.attemptId), endedAt },
        nextBlueprintId: next?.id ?? null, nextRunId: null, reviewCompleted: false,
        phase: "prepared", createdAt: endedAt
      };
      await this.intents.writeCompletionIntent(prepared);
      this.deps.crashPoint?.("completion-intent");
      await this.replayCompletionIntentLocked(prepared);
      return prepared;
    });
    await this.scheduleCompletedIntent(intent);
    return { completed: true, endedAt: intent.archive.endedAt, nextBlueprintId: intent.nextBlueprintId };
  }

  /** Caller already holds the course lock. Replays frozen facts without acquiring another lock. */
  async replayCompletionIntentLocked(intent: CompletionIntent): Promise<void> {
    if (intent.phase === "scheduled") return;
    const archive = intent.archive;
    const session = await this.requireSession(intent.sessionId);
    const run = (await this.deps.store.readRun(intent.runId))!;
    if (run.state === "recovery-required" || run.runId !== archive.runId || session.runId !== archive.runId
      || archive.courseId !== session.courseId || archive.syllabusRevisionId !== session.syllabusRevisionId
      || archive.blueprintId !== session.blueprintId
      || intent.requestHash !== requestHash({ operation: "complete-version", sessionId: intent.sessionId })
      || JSON.stringify(run.activityRefs) !== JSON.stringify(archive.activityRefs)
      || JSON.stringify(session.attempts.map(attempt => attempt.attemptId)) !== JSON.stringify(archive.attemptIds)
      || (session.endedAt !== null && session.endedAt !== archive.endedAt)
      || (run.completionArchiveId !== null && run.completionArchiveId !== archive.archiveId)) {
      throw new AuthoringError(409, "RECOVERY_REQUIRED");
    }
    if (run.state !== "completed") await this.deps.store.saveRun({ ...run, state: "completing" });
    await this.deps.store.writeArchive(archive);
    await this.intents.saveCompletionPhase(intent, "archive");
    this.deps.crashPoint?.("archive");
    await this.deps.store.saveSession({ ...session, endedAt: archive.endedAt });
    await this.intents.saveCompletionPhase(intent, "session");
    this.deps.crashPoint?.("session-close");
    await this.deps.store.saveRun({ ...run, state: "completed", completionArchiveId: archive.archiveId });
    await this.intents.saveCompletionPhase(intent, "run");
    this.deps.crashPoint?.("run-close");
    const progress = await this.deps.learning.readProgress(archive.courseId) ?? {
      courseId: archive.courseId,
      syllabusRevisionId: archive.syllabusRevisionId,
      completedBlueprintIds: [],
      completedAt: {},
      updatedAt: archive.endedAt
    };
    if (progress.syllabusRevisionId !== archive.syllabusRevisionId) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    if (!progress.completedBlueprintIds.includes(archive.blueprintId)) progress.completedBlueprintIds.push(archive.blueprintId);
    progress.completedAt[archive.blueprintId] = archive.endedAt;
    if (progress.updatedAt < archive.endedAt) progress.updatedAt = archive.endedAt;
    await this.deps.learning.saveProgress(progress);
    await this.intents.saveCompletionPhase(intent, "progress");
    this.deps.crashPoint?.("completion-progress");
    // Both effects compensate independently; either failure must preserve completion and allow the other.
    if (!intent.reviewCompleted && this.deps.review) {
      try {
        await this.deps.review.writeMarker({ kind: "activity-run", courseId: archive.courseId,
          syllabusRevisionId: archive.syllabusRevisionId, blueprintId: archive.blueprintId,
          runId: archive.runId, archiveId: archive.archiveId, requestedAt: archive.endedAt });
        await this.intents.saveCompletionPhase(intent, "marker");
        this.deps.crashPoint?.("marker");
        const resolver = this.deps.resolver ?? new ReviewSourceResolver({
          versions: new VersionStore(this.deps.syllabus.versionsRoot, this.deps.syllabus.versionsRoot),
          adaptive: this.deps.store
        });
        await deriveAdaptiveReviewItems({
          review: this.deps.review,
          adaptive: this.deps.store,
          resolver,
          now: () => new Date(archive.endedAt)
        }, archive);
        await this.deps.review.deleteMarker(archive.courseId, archive.runId);
        intent.reviewCompleted = true;
        await this.intents.saveCompletionPhase(intent, "review");
        this.deps.crashPoint?.("review");
      } catch { /* The marker and intent preserve missing review effects. */ }
    }
    if (intent.nextBlueprintId && !intent.nextRunId) {
      try {
        const pending = await this.deps.store.ensurePending({ courseId: archive.courseId,
          syllabusRevisionId: archive.syllabusRevisionId, blueprintId: intent.nextBlueprintId, learnerId: archive.learnerId });
        intent.nextRunId = pending.run.runId;
        await this.intents.saveCompletionPhase(intent, "next-run");
        this.deps.crashPoint?.("next-run");
      } catch { /* Pending allocation is retried from the frozen identity. */ }
    }
    await this.intents.saveCompletionPhase(intent, "committed");
  }

  /** Invoke outside the course lock: generation allocation and providers own their lock boundaries. */
  async scheduleCompletedIntent(intent: CompletionIntent): Promise<void> {
    if (intent.phase === "scheduled") return;
    if (intent.nextBlueprintId && !intent.nextRunId) return;
    try {
      if (intent.nextRunId) await this.deps.generation.scheduleBootstrap(intent.nextRunId);
      if (!intent.reviewCompleted && this.deps.review) return;
      await this.deps.lock.withLock(intent.archive.courseId, async () => {
        const current = await this.intents.readCompletionByKey(intent.sessionId, intent.key);
        if (current?.phase === "committed") await this.intents.saveCompletionPhase(current, "scheduled");
      });
    } catch { /* Completion is durable; startup or continue retries only the scheduling boundary. */ }
  }

  async replayPendingCompletions(): Promise<void> {
    for (const run of await this.deps.store.listRuns()) {
      const pending = await this.deps.lock.withLock(run.courseId, async () => {
        const intents = await this.intents.listPendingCompletionIntents(run.sessionId);
        for (const intent of intents) await this.replayCompletionIntentLocked(intent);
        return intents;
      });
      for (const intent of pending) await this.scheduleCompletedIntent(intent);
    }
  }

  async ownsSession(sessionId: string): Promise<boolean> {
    return adaptiveSessionIdSchema.safeParse(sessionId).success && (await this.deps.store.readSession(sessionId)) !== null;
  }
  async isAdaptiveCourse(courseId: string): Promise<boolean> {
    const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
    if (pointer.revisionNumber === null) return false;
    const revision = await this.deps.syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
    return revision !== null && runtimeModeOf(revision.content) === "adaptive-activity";
  }
  async startOrResume(courseId: string, blueprintId: string, _key: string): Promise<AdaptiveStartResult> {
    return this.deps.lock.withLock(courseId, async () => {
      const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
      if (pointer.revisionNumber === null || pointer.syllabusRevisionId === null) throw new AuthoringError(404, "VERSION_NOT_FOUND");
      const revision = await this.deps.syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      if (!revision || runtimeModeOf(revision.content) !== "adaptive-activity") throw new AuthoringError(409, "RUNTIME_MODE_CONFLICT");
      const progress = await this.deps.learning.readProgress(courseId);
      if (progress?.completedBlueprintIds.includes(blueprintId)) throw new AuthoringError(409, "VERSION_LOCKED");
      const blueprints = revision.content.versionBlueprints;
      if (!blueprints.some(entry => entry.id === blueprintId)) throw new AuthoringError(404, "VERSION_NOT_FOUND");
      if (blueprints.find(entry => !progress?.completedBlueprintIds.includes(entry.id))?.id !== blueprintId) throw new AuthoringError(409, "SESSION_CONFLICT");
      const identity: RunIdentity = { courseId, syllabusRevisionId: pointer.syllabusRevisionId, blueprintId, learnerId: "default" };
      const pending = await this.deps.store.ensurePending(identity);
      if (["completed", "completing"].includes(pending.run.state)) throw new AuthoringError(409, "SESSION_CONFLICT");
      if (pending.run.state === "recovery-required") throw new AuthoringError(409, "RECOVERY_REQUIRED");
      const plan = await this.deps.store.readPlan(pending.run.runId);
      const progressEntries = this.plannedProgress(pending.session, plan?.slots ?? []);
      if (pending.session.startedAt === null || JSON.stringify(progressEntries) !== JSON.stringify(pending.session.activityProgress)) {
        pending.session.startedAt ??= new Date().toISOString();
        pending.session.activityProgress = progressEntries;
        await this.deps.store.saveSession(pending.session);
      }
      return { runtimeMode: "adaptive-activity", created: pending.created, session: { sessionId: pending.session.sessionId, runId: pending.run.runId, runtimeMode: "adaptive-activity" } };
    });
  }
  async getLearningView(sessionId: string): Promise<AdaptiveLearningView> {
    const session = await this.requireSession(sessionId);
    const run = (await this.deps.store.readRun(session.runId))!;
    const plan = await this.deps.store.readPlan(run.runId);
    const snapshots = await Promise.all(run.activityRefs.map(ref => this.requireSource(session, ref.activitySnapshotId)));
    if (snapshots.some(snapshot => snapshot === null)) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    const published = snapshots.filter(snapshot => snapshot !== null);
    const activityProgress = this.plannedProgress(session, plan?.slots ?? []);
    const pendingCompletion = (await this.intents.listPendingCompletionIntents(sessionId)).length > 0;
    return {
      runtimeMode: "adaptive-activity",
      completion: { status: pendingCompletion ? "pending" : session.endedAt !== null ? "completed" : "not-started" },
      session: { sessionId, runId: run.runId, lastActivityId: session.lastActivityId ?? published[0]?.activity.id ?? null, endedAt: session.endedAt, activityProgress,
        attempts: session.attempts.map(({ attemptId, activityId, questionId, bindingId, result, submittedAt, judgedBy }) => ({ attemptId, activityId, questionId, bindingId, result, submittedAt, ...(judgedBy ? { judgedBy } : {}) })) },
      activities: published.map(snapshot => snapshot.activity), questions: published.flatMap(snapshot => snapshot.questions.map(sanitizeQuestion)),
      activitySources: published.map(snapshot => ({ activityId: snapshot.activity.id, source: { kind: "activity-snapshot", runId: run.runId, activitySnapshotId: snapshot.activitySnapshotId } })),
      slots: (plan?.slots ?? []).map(slot => ({ slotId: slot.slotId, title: slot.title, state: activityProgress.find(entry => entry.activityId === slot.slotId)!.state, ready: run.activityRefs.some(ref => ref.slotId === slot.slotId) })),
      generation: run.state === "recovery-required" ? { status: "recovery-required", errorCode: "RECOVERY_REQUIRED" } : await this.deps.generation.statusForRun(run.runId)
    };
  }
  async submitAttempt(sessionId: string, bindingId: string, answer: unknown, key: string, activitySnapshotId: string): Promise<AttemptOutcome> {
    this.requireKey(key);
    const initial = await this.requireSession(sessionId);
    const hash = requestHash({ operation: "attempt", sessionId, bindingId, answer, activitySnapshotId });
    const intent = await this.deps.lock.withLock(initial.courseId, async () => {
      const existing = await this.intents.readAttemptByKey(sessionId, key);
      if (existing) {
        if (existing.requestHash !== hash) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
        await this.replayAttemptIntentLocked(existing);
        return existing;
      }
      const session = await this.requireSession(sessionId);
      const snapshot = await this.requireSource(session, activitySnapshotId);
      const binding = snapshot.activity.questionBindings.find(entry => entry.bindingId === bindingId);
      const question = snapshot.questions.find(entry => entry.id === binding?.questionId);
      if (!binding || !question) throw new AuthoringError(404, "BINDING_NOT_FOUND");
      const boundedAnswer = this.validateAnswer(question, answer);
      await this.requireWritable(session, snapshot);
      if ((await this.intents.listPendingAttemptIntents(sessionId)).some(entry => entry.phase !== "committed")) throw new AuthoringError(409, "RECOVERY_REQUIRED", "Replay the pending answer before submitting another answer");
      const result = judgeAnswer(question, boundedAnswer), submittedAt = new Date().toISOString();
      const feedback = question.type === "self-check" || question.type === "recall-prompt" ? "" : result === "correct" ? question.feedback.correct : question.feedback.incorrect;
      const evidence: EvidenceRecord = { evidenceId: newId("evidence"), attemptId: newId("att"), sessionId, runId: session.runId, activitySnapshotId, activityId: snapshot.activity.id, questionId: question.id, bindingId, answer: boundedAnswer, result, feedback, judgedBy: "rule", submittedAt };
      const attempt: AdaptiveAttemptRecord = { attemptId: evidence.attemptId, runId: session.runId, activitySnapshotId, evidenceId: evidence.evidenceId, activityId: evidence.activityId, questionId: evidence.questionId, bindingId, result, submittedAt, judgedBy: "rule" };
      const activityCompleted = snapshot.activity.completionRule.type === "required-questions-correct" && this.requiredCorrect(snapshot, [...session.attempts, attempt]);
      const intent: AttemptIntent = { intentId: newId("intent"), sessionId, runId: session.runId, key, requestHash: hash, source: { kind: "activity-snapshot", runId: session.runId, activitySnapshotId }, operation: "attempt", activityId: snapshot.activity.id, evidence, attempt, outcome: { result, feedback, activityCompleted, judgedBy: "rule" }, phase: "prepared", createdAt: submittedAt };
      await this.intents.writeAttemptIntent(intent);
      this.deps.crashPoint?.("intent");
      await this.replayAttemptIntentLocked(intent);
      return intent;
    });
    await this.scheduleCommittedIntent(intent);
    return intent.outcome as AttemptOutcome;
  }

  async completeActivity(sessionId: string, activityId: string, key: string, activitySnapshotId: string): Promise<CompleteActivityResult> {
    this.requireKey(key);
    const initial = await this.requireSession(sessionId);
    const hash = requestHash({ operation: "content-read", sessionId, activityId, activitySnapshotId });
    const intent = await this.deps.lock.withLock(initial.courseId, async () => {
      const existing = await this.intents.readAttemptByKey(sessionId, key);
      if (existing) {
        if (existing.requestHash !== hash) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
        await this.replayAttemptIntentLocked(existing);
        return existing;
      }
      const session = await this.requireSession(sessionId);
      const snapshot = await this.requireSource(session, activitySnapshotId);
      if (snapshot.activity.id !== activityId) throw new AuthoringError(409, "CONTENT_SOURCE_MISMATCH");
      await this.requireWritable(session, snapshot, true);
      if (snapshot.activity.completionRule.type === "required-questions-correct" && !this.requiredCorrect(snapshot, session.attempts)) throw new AuthoringError(409, "VERSION_INCOMPLETE");
      if ((await this.intents.listPendingAttemptIntents(sessionId)).some(entry => entry.phase !== "committed")) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      const intent: AttemptIntent = { intentId: newId("intent"), sessionId, runId: session.runId, key, requestHash: hash, source: { kind: "activity-snapshot", runId: session.runId, activitySnapshotId }, operation: "content-read", activityId, evidence: null, attempt: null, outcome: { activityId, completed: true }, phase: "prepared", createdAt: new Date().toISOString() };
      await this.intents.writeAttemptIntent(intent);
      this.deps.crashPoint?.("intent");
      await this.replayAttemptIntentLocked(intent);
      return intent;
    });
    await this.scheduleCommittedIntent(intent);
    return intent.outcome as CompleteActivityResult;
  }

  /** Caller already holds the shared course lock. Replays frozen facts, never rejudges. */
  async replayAttemptIntentLocked(intent: AttemptIntent): Promise<void> {
    if (intent.phase === "scheduled" || intent.phase === "committed") return;
    const session = await this.requireSession(intent.sessionId);
    if (session.runId !== intent.runId || intent.source.kind !== "activity-snapshot") throw new AuthoringError(409, "RECOVERY_REQUIRED");
    const snapshot = await this.requireSource(session, intent.source.activitySnapshotId);
    if (snapshot.activity.id !== intent.activityId) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    if (intent.evidence && intent.attempt) {
      const evidence = intent.evidence, attempt = intent.attempt;
      const question = snapshot.questions.find(entry => entry.id === evidence.questionId);
      const binding = snapshot.activity.questionBindings.find(entry => entry.bindingId === evidence.bindingId);
      if (!question || binding?.questionId !== question.id || evidence.attemptId !== attempt.attemptId || evidence.evidenceId !== attempt.evidenceId || evidence.sessionId !== session.sessionId || evidence.runId !== session.runId || evidence.activitySnapshotId !== snapshot.activitySnapshotId || evidence.activityId !== snapshot.activity.id || attempt.runId !== session.runId || attempt.activitySnapshotId !== snapshot.activitySnapshotId || attempt.bindingId !== evidence.bindingId || attempt.questionId !== evidence.questionId || attempt.activityId !== evidence.activityId || attempt.result !== evidence.result || attempt.submittedAt !== evidence.submittedAt || !("result" in intent.outcome) || intent.outcome.result !== evidence.result || intent.outcome.feedback !== evidence.feedback) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      this.validateAnswer(question, evidence.answer);
      if (intent.requestHash !== requestHash({ operation: "attempt", sessionId: session.sessionId, bindingId: evidence.bindingId, answer: evidence.answer, activitySnapshotId: evidence.activitySnapshotId })) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      await this.deps.store.writeEvidence(evidence);
      await this.intents.saveAttemptPhase(intent, "evidence");
      this.deps.crashPoint?.("evidence");
      const existing = session.attempts.find(entry => entry.attemptId === attempt.attemptId);
      if (existing && JSON.stringify(existing) !== JSON.stringify(attempt)) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      if (!existing) session.attempts.push(attempt);
      await this.deps.store.saveSession(session);
      await this.intents.saveAttemptPhase(intent, "attempt");
      this.deps.crashPoint?.("attempt");
    } else if (intent.requestHash !== requestHash({ operation: "content-read", sessionId: session.sessionId, activityId: intent.activityId, activitySnapshotId: snapshot.activitySnapshotId })) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    const plan = await this.deps.store.readPlan(session.runId);
    if (!plan) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    session.activityProgress = this.plannedProgress(session, plan.slots);
    const progress = session.activityProgress.find(entry => entry.activityId === intent.activityId);
    if (!progress) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    const completed = "completed" in intent.outcome || intent.outcome.activityCompleted;
    if (progress.state !== "completed") progress.state = completed ? "completed" : "in-progress";
    session.lastActivityId = intent.activityId;
    session.startedAt ??= intent.createdAt;
    await this.deps.store.saveSession(session);
    await this.intents.saveAttemptPhase(intent, "progress");
    this.deps.crashPoint?.("progress");
    await this.intents.saveAttemptPhase(intent, "committed");
  }

  /** Lock-free boundary: generation freezes evidence only after all answer facts committed. */
  async scheduleCommittedIntent(intent: AttemptIntent): Promise<void> {
    if (intent.phase === "scheduled") return;
    try {
      if ("completed" in intent.outcome || intent.outcome.activityCompleted) await this.scheduleBoundary(intent.sessionId);
      const session = await this.requireSession(intent.sessionId);
      await this.deps.lock.withLock(session.courseId, async () => {
        const current = await this.intents.readAttemptByKey(intent.sessionId, intent.key);
        if (current?.phase === "committed") await this.intents.saveAttemptPhase(current, "scheduled");
      });
    } catch { /* Keep committed intent for explicit continuation; answers and progress remain durable. */ }
  }
  async continueRun(sessionId: string, key: string): Promise<JobSummary> {
    this.requireKey(key);
    const initial = await this.requireSession(sessionId);
    const completing = await this.deps.lock.withLock(initial.courseId, async () => {
      const session = await this.requireSession(sessionId);
      const run = (await this.deps.store.readRun(session.runId))!;
      const completions = await this.intents.listPendingCompletionIntents(sessionId);
      if (completions.length > 0) {
        for (const intent of completions) await this.replayCompletionIntentLocked(intent);
        return completions;
      }
      if (run.state === "recovery-required") throw new AuthoringError(409, "RECOVERY_REQUIRED");
      if (run.state === "completing" || run.state === "completed" || session.endedAt !== null) throw new AuthoringError(409, "SESSION_CONFLICT");
      await this.assertCurrent(session);
      for (const intent of await this.intents.listPendingAttemptIntents(sessionId)) await this.replayAttemptIntentLocked(intent);
      return null;
    });
    if (completing) {
      for (const intent of completing) await this.scheduleCompletedIntent(intent);
      const next = completing[0]!.nextRunId;
      return next ? this.deps.generation.statusForRun(next) : { status: "succeeded" };
    }
    const status = await this.scheduleBoundary(sessionId, key);
    for (const intent of await this.intents.listPendingAttemptIntents(sessionId)) await this.scheduleCommittedIntent(intent);
    return status;
  }
  async replayPendingAttempts(): Promise<void> {
    for (const run of await this.deps.store.listRuns()) {
      const intents = await this.deps.lock.withLock(run.courseId, async () => {
        const pending = await this.intents.listPendingAttemptIntents(run.sessionId);
        for (const intent of pending) await this.replayAttemptIntentLocked(intent);
        return pending;
      });
      for (const intent of intents) await this.scheduleCommittedIntent(intent);
    }
  }
  private async scheduleBoundary(sessionId: string, retryKey?: string): Promise<JobSummary> {
    const session = await this.requireSession(sessionId);
    const run = (await this.deps.store.readRun(session.runId))!;
    const status = await this.deps.generation.statusForRun(run.runId);
    if (status.status === "recovery-required" || run.state === "recovery-required") throw new AuthoringError(409, "RECOVERY_REQUIRED");
    if (retryKey && status.status === "failed" && status.jobId) {
      const job = await this.deps.store.readJob(status.jobId);
      if (job && (job.kind === "plan" ? run.planId === null : !run.activityRefs.some(ref => ref.slotId === job.slotId))) return this.deps.generation.retry(status.jobId, requestHash(retryKey));
    }
    if (run.activityRefs.length === 0) return this.deps.generation.scheduleBootstrap(run.runId);
    if (run.activityRefs.every(ref => session.activityProgress.some(entry => entry.activityId === ref.slotId && entry.state === "completed"))) return this.deps.generation.scheduleNext(run.runId);
    return status;
  }
  private requireKey(key: string): void {
    if (typeof key !== "string" || key.trim() === "" || key.length > 255) throw new AuthoringError(400, "IDEMPOTENCY_KEY_REUSED");
  }
  private async requireSource(session: AdaptiveSessionRecord, activitySnapshotId: string): Promise<ActivitySnapshot> {
    const run = (await this.deps.store.readRun(session.runId))!;
    if (!run.activityRefs.some(ref => ref.activitySnapshotId === activitySnapshotId)) throw new AuthoringError(409, "CONTENT_SOURCE_MISMATCH");
    const snapshot = await this.deps.store.readActivity(run.runId, activitySnapshotId);
    const ref = run.activityRefs.find(entry => entry.activitySnapshotId === activitySnapshotId)!;
    if (!snapshot || ref.slotId !== snapshot.slotId || ref.inputHash !== snapshot.provenance.inputHash || ref.jobId !== snapshot.provenance.jobId) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    return snapshot;
  }
  private async assertCurrent(session: AdaptiveSessionRecord): Promise<void> {
    const pointer = await this.deps.syllabus.readCurrentPointer(session.courseId);
    if (pointer.syllabusRevisionId !== session.syllabusRevisionId) throw new AuthoringError(409, "SYLLABUS_CHANGED");
    const progress = await this.deps.learning.readProgress(session.courseId);
    if (progress?.completedBlueprintIds.includes(session.blueprintId)) throw new AuthoringError(409, "VERSION_LOCKED");
  }
  private async requireWritable(session: AdaptiveSessionRecord, snapshot: ActivitySnapshot, allowCompleted = false): Promise<void> {
    const run = (await this.deps.store.readRun(session.runId))!;
    if (run.state === "recovery-required") throw new AuthoringError(409, "RECOVERY_REQUIRED");
    if ((await this.intents.listPendingCompletionIntents(session.sessionId)).length > 0 || ["completing", "completed"].includes(run.state) || session.endedAt !== null) throw new AuthoringError(409, "SESSION_CONFLICT");
    await this.assertCurrent(session);
    const plan = await this.deps.store.readPlan(session.runId);
    const index = plan?.slots.findIndex(slot => slot.slotId === snapshot.slotId) ?? -1;
    if (!plan || index < 0 || plan.slots.slice(0, index).some(slot => !session.activityProgress.some(entry => entry.activityId === slot.slotId && entry.state === "completed"))) throw new AuthoringError(409, "VERSION_LOCKED");
    if (!allowCompleted && session.activityProgress.some(entry => entry.activityId === snapshot.slotId && entry.state === "completed")) throw new AuthoringError(409, "VERSION_LOCKED");
  }
  private requiredCorrect(snapshot: ActivitySnapshot, attempts: AdaptiveAttemptRecord[]): boolean {
    const required = snapshot.activity.questionBindings.filter(binding => binding.required);
    return required.length > 0 && required.every(binding => attempts.some(attempt => attempt.activitySnapshotId === snapshot.activitySnapshotId && attempt.bindingId === binding.bindingId && attempt.questionId === binding.questionId && attempt.result === "correct"));
  }
  private validateAnswer(question: Question, answer: unknown): string | string[] {
    const invalid = (): never => { throw new AuthoringError(400, "INVALID_ANSWER"); };
    if (question.type === "multiple-choice") {
      if (!Array.isArray(answer) || answer.length > 10 || answer.some(value => typeof value !== "string" || !question.choices.some(choice => choice.id === value)) || new Set(answer).size !== answer.length) return invalid();
      return [...answer] as string[];
    }
    if (typeof answer !== "string" || answer.length > 4000) return invalid();
    if (question.type === "single-choice" && !question.choices.some(choice => choice.id === answer)) return invalid();
    if (question.type === "self-check" && answer !== "pass" && answer !== "gap-found") return invalid();
    return answer;
  }

  async versionStatuses(courseId: string) {
    const pointer = await this.deps.syllabus.readCurrentPointer(courseId);
    if (pointer.revisionNumber === null || pointer.syllabusRevisionId === null) throw new AuthoringError(404, "VERSION_NOT_FOUND");
    const revision = await this.deps.syllabus.readRevision(courseId, `rev-${pointer.revisionNumber}`);
    if (!revision) throw new AuthoringError(404, "COURSE_NOT_FOUND");
    const progress = await this.deps.learning.readProgress(courseId);
    const syllabusRevisionId = pointer.syllabusRevisionId;
    const versions = await Promise.all(revision.content.versionBlueprints.map(async blueprint => {
      const run = await this.deps.store.findRun({ courseId, syllabusRevisionId, blueprintId: blueprint.id, learnerId: "default" });
      const plan = run ? await this.deps.store.readPlan(run.runId) : null;
      const session = run ? await this.deps.store.readSession(run.sessionId) : null;
      const completionPending = run ? (await this.intents.listPendingCompletionIntents(run.sessionId)).length > 0 : false;
      const generation: JobSummary = run?.state === "recovery-required" ? { status: "recovery-required", errorCode: "RECOVERY_REQUIRED" } : run ? await this.deps.generation.statusForRun(run.runId) : { status: "not-started" };
      return { blueprintId: blueprint.id, title: blueprint.title, hasSnapshot: false, completed: (progress?.completedBlueprintIds.includes(blueprint.id) ?? false) && !completionPending,
        runtimeMode: "adaptive-activity" as const, ...(run ? { sessionId: run.sessionId, runId: run.runId } : {}),
        ready: (run?.activityRefs.length ?? 0) > 0, plannedCount: plan?.slots.length ?? 0, readyCount: run?.activityRefs.length ?? 0,
        completedCount: session?.activityProgress.filter(entry => entry.state === "completed").length ?? 0,
        generationStatus: generation.status, ...(generation.jobId ? { jobId: generation.jobId, generationJobId: generation.jobId } : {}), ...(generation.errorCode ? { errorCode: generation.errorCode, generationErrorCode: generation.errorCode } : {}) };
    }));
    return { courseId, syllabusRevisionId, versions };
  }

  private async requireSession(sessionId: string): Promise<AdaptiveSessionRecord> {
    if (!adaptiveSessionIdSchema.safeParse(sessionId).success) throw new AuthoringError(404, "SESSION_NOT_FOUND");
    const session = await this.deps.store.readSession(sessionId);
    if (!session) throw new AuthoringError(404, "SESSION_NOT_FOUND");
    return session;
  }
  private plannedProgress(session: AdaptiveSessionRecord, slots: Array<{ slotId: string }>) {
    return slots.map(slot => ({ activityId: slot.slotId, state: session.activityProgress.find(entry => entry.activityId === slot.slotId)?.state ?? "not-started" as const }));
  }
}
