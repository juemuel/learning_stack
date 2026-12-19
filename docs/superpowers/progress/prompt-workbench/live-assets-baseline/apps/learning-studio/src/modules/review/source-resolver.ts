import { contentSourceSchema, type ContentSource } from "../../shared/adaptive-contracts.js";
import { COURSE_ID_RE, validateSnapshotConsistency, type Activity, type Question } from "../../shared/version-contracts.js";
import type { VersionStore } from "../generation/version-store.js";
import type { AdaptiveStore } from "../adaptive/adaptive-store.js";
import { AuthoringError } from "../authoring/errors.js";

export interface ResolvedReviewContents {
  activities: Activity[];
  questions: Question[];
  syllabusRevisionId: string;
  blueprintId: string;
}

/** Server-only historical content loader. Public callers sanitize questions at their output boundary. */
export class ReviewSourceResolver {
  constructor(readonly deps: { versions: VersionStore; adaptive?: AdaptiveStore }) {}

  async contents(courseId: string, source: ContentSource): Promise<ResolvedReviewContents> {
    if (!COURSE_ID_RE.test(courseId) || !contentSourceSchema.safeParse(source).success) return this.missing();
    if (source.kind === "version-snapshot") {
      const location = await this.deps.versions.locateSnapshot(courseId, source.snapshotId);
      if (!location) return this.missing();
      const snapshot = await this.deps.versions.readSnapshot(courseId, location.syllabusRevisionId, location.blueprintId, source.snapshotId);
      if (!snapshot) return this.missing();
      const metadata = snapshot.manifest.metadata;
      const [contentHash, questionHash] = await Promise.all([
        this.deps.versions.fileSha256(courseId, location.syllabusRevisionId, location.blueprintId, source.snapshotId, "content"),
        this.deps.versions.fileSha256(courseId, location.syllabusRevisionId, location.blueprintId, source.snapshotId, "questions")
      ]);
      if (metadata.snapshotId !== source.snapshotId || metadata.courseId !== courseId
        || metadata.syllabusRevisionId !== location.syllabusRevisionId || metadata.versionBlueprintId !== location.blueprintId
        || contentHash !== snapshot.manifest.contentSha256 || questionHash !== snapshot.manifest.questionsSha256
        || validateSnapshotConsistency(snapshot).length > 0) return this.missing();
      return { activities: snapshot.content.activities, questions: snapshot.questions.questions, ...location };
    }
    if (!this.deps.adaptive) return this.missing();
    const run = await this.deps.adaptive.readRun(source.runId);
    if (!run || run.courseId !== courseId) return this.missing();
    const ref = run.activityRefs.find(entry => entry.activitySnapshotId === source.activitySnapshotId);
    if (!ref) return this.missing();
    const snapshot = await this.deps.adaptive.readActivity(source.runId, source.activitySnapshotId);
    if (!snapshot || snapshot.runId !== run.runId || snapshot.planId !== run.planId
      || snapshot.slotId !== ref.slotId || snapshot.provenance.jobId !== ref.jobId || snapshot.provenance.inputHash !== ref.inputHash
      || snapshot.identity.courseId !== courseId || snapshot.identity.syllabusRevisionId !== run.syllabusRevisionId
      || snapshot.identity.blueprintId !== run.blueprintId || snapshot.identity.learnerId !== run.learnerId) return this.missing();
    return { activities: [snapshot.activity], questions: snapshot.questions,
      syllabusRevisionId: run.syllabusRevisionId, blueprintId: run.blueprintId };
  }

  async resolve(courseId: string, source: ContentSource, questionId: string): Promise<{
    question: Question; syllabusRevisionId: string; blueprintId: string; activityId: string | null;
  }> {
    const contents = await this.contents(courseId, source);
    const question = contents.questions.find(entry => entry.id === questionId);
    const activity = contents.activities.find(entry => entry.questionBindings.some(binding => binding.questionId === questionId));
    if (!question || (source.kind === "activity-snapshot" && !activity)) return this.missing();
    return { question, syllabusRevisionId: contents.syllabusRevisionId,
      blueprintId: contents.blueprintId, activityId: activity?.id ?? null };
  }

  private missing(): never {
    throw new AuthoringError(404, "REVIEW_ITEM_NOT_FOUND", "Historical review source is unreadable");
  }
}
