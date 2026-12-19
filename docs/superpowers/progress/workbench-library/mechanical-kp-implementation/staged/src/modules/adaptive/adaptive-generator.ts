import type { PromptSnapshot } from "../prompts/prompt-bundle.js";
import type { Activity, Question } from "../../shared/version-contracts.js";
import type { ContentSource, RunIdentity, Slot, VersionTeachingPlan } from "../../shared/adaptive-contracts.js";
import type { LearningDesignContract, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";
import type { SanitizedQuestion } from "../../shared/question-judging.js";
import type { EvidenceRecord } from "./adaptive-server-contracts.js";

export interface PlanContext {
  identity: RunIdentity;
  contractRevisionId: string;
  learningDesign: LearningDesignContract;
  teachingNorms: TeachingNorms;
  blueprint: VersionBlueprint;
  previousSummaries: string[];
}
export interface GeneratedPlan {
  slots: Slot[];
  requiredCoverage: string[];
}
export interface ActivityContext extends PlanContext {
  runId: string;
  plan: VersionTeachingPlan;
  slot: Slot;
  history: Array<{ source: ContentSource; summary: string; coveredGoals: string[] }>;
  /** New inputs bind semantic question text to each evidence source. Historical frozen inputs may lack it. */
  evidence: Array<EvidenceRecord & { question?: SanitizedQuestion }>;
  evidenceState: "known" | "unknown";
  remainingLoadBudget: Record<string, number | null>;
}
export interface GeneratedActivity {
  activity: Activity;
  questions: Question[];
  coveredGoals: string[];
  teachingSummary: string;
}
export type AdaptiveRawCaptureMetadata = { requestHash: string } & (
  | { phase: "draft" | "final"; pipelineVersion: "adaptive-ai-editor-v1" }
  | { phase: "draft" | "editor" | "final"; pipelineVersion: "adaptive-ai-assessment-v2" }
);
export type AdaptiveNormalizationChange = { path: string; from: "missing"; to: false } | { path: string; from: string; to: string };
export interface AdaptiveGenerationStrategy {
  freezePrompts?(snapshot?:PromptSnapshot): AdaptiveGenerationStrategy;
  plan(context: PlanContext): Promise<GeneratedPlan>;
  generateActivity(context: ActivityContext): Promise<GeneratedActivity>;
  /** Per-attempt instance avoids sharing a diagnostic sink between concurrent runs. */
  withCaptureRaw?(captureRaw: (text: string, metadata?: AdaptiveRawCaptureMetadata) => Promise<void>, captureNormalization?: (changes: AdaptiveNormalizationChange[]) => Promise<void>): AdaptiveGenerationStrategy;
}
/** Explicit offline developer provider. Never used as a failure fallback. */
export class FakeAdaptiveGenerator implements AdaptiveGenerationStrategy {
  async plan(context: PlanContext): Promise<GeneratedPlan> {
    const stages = context.learningDesign.progression;
    const slots = (stages.length ? stages : [{ stage: "Read", purpose: context.blueprint.learningGoal }]).map((stage, order) => ({
      slotId: context.blueprint.id + "-activity-" + (order + 1),
      order,
      title: stage.stage,
      goal: stage.purpose,
      dependsOn: order ? [context.blueprint.id + "-activity-" + order] : [],
      requiredCoverage: [context.blueprint.learningGoal],
      requiredSections: order === 0 ? [...new Set([...context.learningDesign.contentPolicy.requiredSections, ...context.teachingNorms.requiredContentSections])] : []
    }));
    return { slots, requiredCoverage: [context.blueprint.learningGoal] };
  }
  async generateActivity(context: ActivityContext): Promise<GeneratedActivity> {
    const id = context.slot.slotId;
    return {
      activity: {
        id, title: context.slot.title, kind: "reading", purpose: context.slot.goal,
        contentBlocks: [{ type: "prose", blockId: id + "-body", paragraphs: ["Explicit fake provider: " + context.slot.goal, ...context.slot.requiredSections] }],
        questionBindings: [], completionRule: { type: "content-read" }
      },
      questions: [], coveredGoals: [...context.slot.requiredCoverage],
      teachingSummary: "Explicit fake provider summary: " + context.slot.goal
    };
  }
}
