import { expect, it } from 'vitest';
import { resolveAssessmentQuestionFormats } from '../../src/modules/syllabus/assessment-question-formats.js';
import { buildActivityRequest } from '../../src/modules/adaptive/ai-adaptive-generator.js';
import { validateActivity } from '../../src/modules/adaptive/adaptive-quality-gate.js';
import { harness, activity } from './adaptive-fixtures.js';
import type { ActivityContext } from '../../src/modules/adaptive/adaptive-generator.js';

it('resolves only known broad assessment containers, preserving explicit restrictions', () => {
  expect(resolveAssessmentQuestionFormats(['课后练习', '模拟考试'])).toEqual(['single-choice', 'multiple-choice', 'short-answer']);
  expect(resolveAssessmentQuestionFormats(['short-answer'])).toEqual(['short-answer']);
  expect(resolveAssessmentQuestionFormats(['课后练习', 'short-answer', '模拟考试'])).toEqual(['short-answer']);
  expect(resolveAssessmentQuestionFormats(['单选题', '多选题', '简答题'])).toEqual(['single-choice', 'multiple-choice', 'short-answer']);
  expect(resolveAssessmentQuestionFormats(['self-check', 'recall-prompt'])).toEqual(['self-check', 'recall-prompt']);
  expect(resolveAssessmentQuestionFormats(['课后练习', 'self-check'])).toEqual(['self-check']);
  expect(resolveAssessmentQuestionFormats(['模拟考试', 'recall-prompt'])).toEqual(['recall-prompt']);
  expect(resolveAssessmentQuestionFormats(['未知评估'])).toEqual([]);
  expect(resolveAssessmentQuestionFormats(['模拟考试', '未知评估'])).toEqual([]);
  expect(resolveAssessmentQuestionFormats(['single-choice', '未知评估'])).toEqual([]);
});

it('uses one resolved policy for request and gate without rewriting frozen context', async () => {
  const h = await harness();
  const slot = { slotId: 'a0', order: 0, title: 'Interest', goal: h.context.blueprint.learningGoal, dependsOn: [], requiredCoverage: [h.context.blueprint.learningGoal], requiredSections: h.context.learningDesign.contentPolicy.requiredSections };
  const ctx: ActivityContext = { ...h.context, runId: h.run.runId, plan: { planId: 'plan-' + '1'.repeat(16), identity: h.context.identity, slots: [slot], requiredCoverage: slot.requiredCoverage, inputHash: '1'.repeat(64), generatedAt: '2026-10-08T00:00:00.000Z' }, slot, history: [], evidence: [], evidenceState: 'unknown', remainingLoadBudget: {} };
  ctx.learningDesign.assessment.formats = ['课后练习', '模拟考试'];
  const before = JSON.stringify(ctx);
  const request = JSON.parse(buildActivityRequest(ctx).user);
  expect(request.resolvedQuestionFormats).toEqual(['single-choice', 'multiple-choice', 'short-answer']);
  expect(request.learningDesign.assessment.formats).toEqual(['课后练习', '模拟考试']);
  const payload = activity(ctx);
  payload.questions = [{ id: 'q', type: 'single-choice', prompt: '100 at 10% for one year?', choices: [{ id: 'a', text: '110' }, { id: 'b', text: '100' }], correctChoiceId: 'a', feedback: { correct: 'Correct', incorrect: 'Revisit interest' }, knowledgePointIds: [], reviewable: true }];
  payload.activity.questionBindings = [{ bindingId: 'b', questionId: 'q', placement: 'activity-end', required: true, order: 0 }];
  payload.activity.completionRule = { type: 'required-questions-correct' };
  expect((await validateActivity(ctx, payload)).ok).toBe(true);
  expect(JSON.stringify(ctx)).toBe(before);
  ctx.learningDesign.assessment.formats = ['模拟考试', 'short-answer'];
  expect((await validateActivity(ctx, payload)).ok).toBe(false);
  ctx.learningDesign.assessment.formats = ['未知评估'];
  expect((await validateActivity(ctx, payload)).ok).toBe(false);
  expect((await validateActivity(ctx, activity(ctx))).ok).toBe(true);
});
