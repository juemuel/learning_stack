import type { PlanContext, ActivityContext } from "../adaptive/adaptive-generator.js";
import type { AIGatewayRequest } from "../ai/ai-gateway.js";
import { resolveAssessmentQuestionFormats } from "../syllabus/assessment-question-formats.js";
import { promptText, type PromptSnapshot } from "./prompt-bundle.js";
export type DraftDiagnostics = { scope: "local-structure-only"; semantic: "not-run"; publishedSnapshotsChecked: 0; ok: boolean; errorCode?: "SCHEMA_FAILED" | "QUALITY_GATE_FAILED"; issues?: string[] };

export namespace AcceptedLayout {
function stableContext(context: PlanContext): PlanContext {
  return {
    identity: context.identity,
    contractRevisionId: context.contractRevisionId,
    learningDesign: context.learningDesign,
    teachingNorms: context.teachingNorms,
    blueprint: context.blueprint,
    previousSummaries: context.previousSummaries
  };
}
function derivedEvidenceBrief(context: ActivityContext, snapshot: PromptSnapshot) {
  type Attempt = { rawAnswer: string | string[]; answerText: string | string[]; result: string; feedback: string };
  const groups = new Map<string, { questionId: string; questionPrompt: string | null; questionType: string | null; hasError: boolean; correctedAfterError: boolean; attempts: Attempt[] }>();
  for (const evidence of context.evidence) {
    const key = evidence.activitySnapshotId + ":" + evidence.bindingId;
    let group = groups.get(key);
    if (!group) {
      group = { questionId: evidence.questionId, questionPrompt: evidence.question?.prompt ?? null, questionType: evidence.question?.type ?? null, hasError: false, correctedAfterError: false, attempts: [] };
      groups.set(key, group);
    }
    const choices = evidence.question?.choices;
    const translate = (answer: string) => choices?.find(choice => choice.id === answer)?.text ?? answer;
    const answerText = Array.isArray(evidence.answer) ? evidence.answer.map(translate) : translate(evidence.answer);
    if (evidence.result === "correct" && group.hasError) group.correctedAfterError = true;
    if (evidence.result === "incorrect") group.hasError = true;
    group.attempts.push({ rawAnswer: evidence.answer, answerText, result: evidence.result, feedback: evidence.feedback });
  }
  const questions = [...groups.values()];
  const requiresRepair = questions.some(question => question.hasError);
  return {
    evidenceState: context.evidenceState, requiresRepair, questions,
    instruction: requiresRepair
      ? promptText(snapshot, "shared.evidence.01.guidance")
      : promptText(snapshot, "shared.evidence.02.guidance")
  };
}
export function buildPlanRequest(context: PlanContext, snapshot: PromptSnapshot): AIGatewayRequest {
  return { system: promptText(snapshot, "activity-plan.system.guidance"), user: JSON.stringify({ ...stableContext(context), coverageAllocationCandidates: context.learningDesign.progression.map(stage => ({ stage: stage.stage, purpose: stage.purpose, expectedEvidence: stage.expectedEvidence })) }, null, 2) };
}
export function buildActivityRequest(context: ActivityContext, snapshot: PromptSnapshot): AIGatewayRequest {
  const input = {
    ...stableContext(context),
    runId: context.runId,
    plan: context.plan,
    slot: context.slot,
    history: context.history,
    evidence: context.evidence,
    evidenceState: context.evidenceState,
    remainingLoadBudget: context.remainingLoadBudget,
    resolvedQuestionFormats: resolveAssessmentQuestionFormats(context.learningDesign.assessment.formats),
    outputRequirements: {
      idPrefix: context.slot.slotId + "-",
      fixedEnvelope: { activityId: context.slot.slotId, coveredGoals: context.slot.requiredCoverage, requiredSectionHeadings: context.slot.requiredSections },
      rules: [
        promptText(snapshot, "shared.symbolic-checklist.guidance"),
        promptText(snapshot, "shared.symbolic-repair.guidance"),
        promptText(snapshot, "activity-draft.user.01.guidance"),
        promptText(snapshot, "activity-draft.user.02.guidance"),
        promptText(snapshot, "activity-draft.user.03.guidance"),
        promptText(snapshot, "activity-draft.user.04.guidance"),
        promptText(snapshot, "activity-draft.user.05.guidance"),
        promptText(snapshot, "activity-draft.user.06.guidance"),
        promptText(snapshot, "activity-draft.user.07.guidance"),
        promptText(snapshot, "activity-draft.user.08.guidance"),
        promptText(snapshot, "activity-draft.user.09.guidance"),
        promptText(snapshot, "activity-draft.user.10.guidance"),
        promptText(snapshot, "activity-draft.user.11.guidance")
      ]
    },
    finalEvidenceBrief: derivedEvidenceBrief(context, snapshot)
  };
  return { system: promptText(snapshot, "activity-draft.system.guidance"), user: JSON.stringify(input, null, 2) };
}
export function buildActivityEditorRequest(_context: ActivityContext, draft: unknown, originalRequest: AIGatewayRequest, snapshot: PromptSnapshot): AIGatewayRequest {
  return { system: promptText(snapshot, "activity-editor.system.guidance"), providerThinking: true, user: JSON.stringify({ context: JSON.parse(originalRequest.user), originalRequest, draft, repairPriorities: [promptText(snapshot, "shared.symbolic-checklist.guidance"), promptText(snapshot, "shared.symbolic-repair.guidance")] }, null, 2) };
}
export function buildActivityAssessmentReviewRequest(originalRequest: AIGatewayRequest, edited: unknown, snapshot: PromptSnapshot): AIGatewayRequest {
  const frozen = JSON.parse(originalRequest.user);
  return {
    system: promptText(snapshot, "activity-assessment.system.01.guidance"),
    providerThinking: true,
    user: JSON.stringify({ goal: frozen.slot.goal, requiredCoverage: frozen.slot.requiredCoverage, resolvedQuestionFormats: frozen.resolvedQuestionFormats, evidenceState: frozen.evidenceState, edited }, null, 2)
  };
}
}

export namespace DevelopmentLayout {
function stableContext(context: PlanContext): PlanContext {
  return {
    identity: context.identity,
    contractRevisionId: context.contractRevisionId,
    learningDesign: context.learningDesign,
    teachingNorms: context.teachingNorms,
    blueprint: context.blueprint,
    previousSummaries: context.previousSummaries
  };
}
function derivedEvidenceBrief(context: ActivityContext, snapshot: PromptSnapshot) {
  type Attempt = { rawAnswer: string | string[]; answerText: string | string[]; result: string; feedback: string };
  const groups = new Map<string, { questionId: string; questionPrompt: string | null; questionType: string | null; hasError: boolean; correctedAfterError: boolean; attempts: Attempt[] }>();
  for (const evidence of context.evidence) {
    const key = evidence.activitySnapshotId + ":" + evidence.bindingId;
    let group = groups.get(key);
    if (!group) {
      group = { questionId: evidence.questionId, questionPrompt: evidence.question?.prompt ?? null, questionType: evidence.question?.type ?? null, hasError: false, correctedAfterError: false, attempts: [] };
      groups.set(key, group);
    }
    const choices = evidence.question?.choices;
    const translate = (answer: string) => choices?.find(choice => choice.id === answer)?.text ?? answer;
    const answerText = Array.isArray(evidence.answer) ? evidence.answer.map(translate) : translate(evidence.answer);
    if (evidence.result === "correct" && group.hasError) group.correctedAfterError = true;
    if (evidence.result === "incorrect") group.hasError = true;
    group.attempts.push({ rawAnswer: evidence.answer, answerText, result: evidence.result, feedback: evidence.feedback });
  }
  const questions = [...groups.values()];
  const requiresRepair = questions.some(question => question.hasError);
  return {
    evidenceState: context.evidenceState, requiresRepair, questions,
    instruction: requiresRepair
      ? promptText(snapshot, "shared.evidence.01.guidance")
      : promptText(snapshot, "shared.evidence.02.guidance")
  };
}
export function buildPlanRequest(context: PlanContext, snapshot: PromptSnapshot): AIGatewayRequest {
  return { system: promptText(snapshot, "activity-plan.system.guidance"), user: JSON.stringify({ ...stableContext(context), coverageAllocationCandidates: context.learningDesign.progression.map(stage => ({ stage: stage.stage, purpose: stage.purpose, expectedEvidence: stage.expectedEvidence })) }, null, 2) };
}
export function buildActivityRequest(context: ActivityContext, snapshot: PromptSnapshot): AIGatewayRequest {
  const input = {
    ...stableContext(context),
    runId: context.runId,
    plan: context.plan,
    slot: context.slot,
    history: context.history,
    evidence: context.evidence,
    evidenceState: context.evidenceState,
    remainingLoadBudget: context.remainingLoadBudget,
    resolvedQuestionFormats: resolveAssessmentQuestionFormats(context.learningDesign.assessment.formats),
    teachingStylePolicy: promptText(snapshot, "shared.teaching-style.guidance"),
    outputRequirements: {
      idPrefix: context.slot.slotId + "-",
      fixedEnvelope: { activityId: context.slot.slotId, coveredGoals: context.slot.requiredCoverage, requiredSectionHeadings: context.slot.requiredSections },
      rules: [
        promptText(snapshot, "shared.teaching-style.guidance"),
        promptText(snapshot, "shared.final-checklist.guidance"),
        promptText(snapshot, "shared.symbolic-checklist.guidance"),
        promptText(snapshot, "shared.symbolic-repair.guidance"),
        promptText(snapshot, "activity-draft.user.01.guidance"),
        promptText(snapshot, "activity-draft.user.02.guidance"),
        promptText(snapshot, "activity-draft.user.03.guidance"),
        promptText(snapshot, "activity-draft.user.04.guidance"),
        promptText(snapshot, "activity-draft.user.05.guidance"),
        promptText(snapshot, "activity-draft.user.06.guidance"),
        promptText(snapshot, "activity-draft.user.07.guidance"),
        promptText(snapshot, "activity-draft.user.08.guidance"),
        promptText(snapshot, "activity-draft.user.09.guidance"),
        promptText(snapshot, "activity-draft.user.10.guidance"),
        promptText(snapshot, "activity-draft.user.11.guidance")
      ]
    },
    finalEvidenceBrief: derivedEvidenceBrief(context, snapshot)
  };
  return { system: promptText(snapshot, "activity-draft.system.guidance"), user: JSON.stringify(input, null, 2) };
}
export function buildActivityEditorRequest(_context: ActivityContext, draft: unknown, originalRequest: AIGatewayRequest, draftDiagnostics: DraftDiagnostics | undefined, snapshot: PromptSnapshot): AIGatewayRequest {
  return { system: promptText(snapshot, "activity-editor.system.guidance"), providerThinking: true, user: JSON.stringify({ context: JSON.parse(originalRequest.user), originalRequest, draft, draftDiagnostics, teachingStylePolicy: promptText(snapshot, "shared.teaching-style.guidance"), finalOutputChecklist: promptText(snapshot, "shared.final-checklist.guidance"), repairPriorities: [promptText(snapshot, "shared.symbolic-checklist.guidance"), promptText(snapshot, "shared.symbolic-repair.guidance")] }, null, 2) };
}
export function buildActivityAssessmentReviewRequest(originalRequest: AIGatewayRequest, edited: unknown, snapshot: PromptSnapshot): AIGatewayRequest {
  const frozen = JSON.parse(originalRequest.user);
  return {
    system: promptText(snapshot, "shared.teaching-style.guidance") + promptText(snapshot, "activity-assessment.system.01.guidance"),
    providerThinking: true,
    user: JSON.stringify({ teachingStylePolicy: promptText(snapshot, "shared.teaching-style.guidance"), goal: frozen.slot.goal, requiredCoverage: frozen.slot.requiredCoverage, resolvedQuestionFormats: frozen.resolvedQuestionFormats, evidenceState: frozen.evidenceState, edited }, null, 2)
  };
}
}
