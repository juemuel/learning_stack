import type { Activity, Question } from "../../shared/version-contracts.js";
import { activitySchema } from "../../shared/version-contracts.js";
import type { AdaptiveLearningService } from "../adaptive/adaptive-learning-service.js";
import { AuthoringError } from "../authoring/errors.js";
import type { LearningService } from "../learning/learning-service.js";

export interface TutorContext {
  sessionId: string;
  activityId: string;
  sourceId: string;
  courseId: string;
  blueprintId: string;
  activity: Pick<Activity, "title" | "purpose" | "contentBlocks">;
  questions: Array<{ type: string; prompt: string; choices?: Array<{ text: string }> }>;
}

/** Read and validate exact immutable sources; never create a session or expose judging data. */
export class TutorContextResolver {
  constructor(private readonly learning: LearningService, private readonly adaptive?: AdaptiveLearningService) {}

  async resolve(sessionId: string, activityId: string, sourceId: string): Promise<TutorContext> {
    let activity: Activity | undefined;
    let questions: Array<Pick<Question, "id" | "type" | "prompt"> & { choices?: Array<{ text: string }> }>;
    let courseId: string;
    let blueprintId: string;
    let progress: Array<{ activityId: string; state: string }>;
    if (this.adaptive && await this.adaptive.ownsSession(sessionId)) {
      const view = await this.adaptive.getLearningView(sessionId);
      if (view.generation.status === "recovery-required") throw new AuthoringError(409, "RECOVERY_REQUIRED");
      const source = view.activitySources.find(entry => entry.activityId === activityId)?.source;
      if (!source || source.activitySnapshotId !== sourceId) throw new AuthoringError(409, "CONTENT_SOURCE_MISMATCH");
      const snapshot = await this.adaptive.deps.store.readActivity(source.runId, sourceId);
      if (!snapshot || snapshot.activity.id !== activityId) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      activity = snapshot.activity;
      questions = snapshot.questions;
      courseId = snapshot.identity.courseId;
      blueprintId = snapshot.identity.blueprintId;
      progress = view.session.activityProgress;
    } else {
      const view = await this.learning.getLearningView(sessionId);
      const session = view.session;
      if (session.sessionId !== sessionId || session.snapshotId !== sourceId) throw new AuthoringError(409, "CONTENT_SOURCE_MISMATCH");
      const store = this.learning.deps.versions;
      const snapshot = await store.readSnapshot(session.courseId, session.syllabusRevisionId, session.blueprintId, sourceId);
      const meta = snapshot?.manifest.metadata;
      if (!snapshot || !meta || meta.courseId !== session.courseId || meta.syllabusRevisionId !== session.syllabusRevisionId
        || meta.versionBlueprintId !== session.blueprintId || meta.snapshotId !== sourceId || session.learnerId !== "default"
        || await store.fileSha256(session.courseId, session.syllabusRevisionId, session.blueprintId, sourceId, "content") !== snapshot.manifest.contentSha256
        || await store.fileSha256(session.courseId, session.syllabusRevisionId, session.blueprintId, sourceId, "questions") !== snapshot.manifest.questionsSha256) {
        throw new AuthoringError(409, "RECOVERY_REQUIRED");
      }
      activity = snapshot.content.activities.find(entry => entry.id === activityId);
      questions = snapshot.questions.questions;
      courseId = session.courseId;
      blueprintId = session.blueprintId;
      progress = session.activityProgress;
    }
    if (!activity) throw new AuthoringError(404, "ACTIVITY_NOT_FOUND");
    const currentId = progress.find(entry => entry.state !== "completed")?.activityId;
    if (!progress.some(entry => entry.activityId === activityId && entry.state === "completed") && currentId !== activityId) {
      throw new AuthoringError(409, "VERSION_LOCKED", "请先完成前面的学习活动。");
    }
    const safe = activitySchema.parse(activity);
    const bound = new Set(safe.questionBindings.map(entry => entry.questionId));
    return { sessionId, activityId, sourceId, courseId, blueprintId,
      activity: { title: safe.title, purpose: safe.purpose, contentBlocks: safe.contentBlocks },
      questions: questions.filter(question => bound.has(question.id)).map(question => ({ type: question.type, prompt: question.prompt,
        ...(question.choices ? { choices: question.choices.map(choice => ({ text: choice.text })) } : {}) })) };
  }
}
