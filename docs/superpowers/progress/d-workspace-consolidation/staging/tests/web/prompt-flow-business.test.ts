import { expect, it } from 'vitest';
import { projectBusinessFlow } from '../../src/web/components/prompt-flow-business.js';
import { preview, run, workspace } from './flow-test-fixtures.js';
const project = (r: ReturnType<typeof run> | null) => projectBusinessFlow(preview.steps, preview.edges, r);
it('every actual registry member is retained once in seven adaptive or three compat stages', () => {
  const adaptive = project(null); expect(adaptive.stages.map(stage => stage.title)).toEqual(['课程设计','课程大纲','活动规划','活动起草','教学编辑','题目复核','活动定稿']);
  expect(adaptive.stages.flatMap(stage => stage.members.map(member => member.templateStepId))).toEqual(preview.steps.map(step => step.templateStepId));
  const compat = workspace.registry['compat-version'], result = projectBusinessFlow(compat.steps, compat.edges, null);
  expect(result.stages.map(stage => stage.title)).toEqual(['学习设计','课程大纲','版本创作']); expect(result.stages.flatMap(stage => stage.members.map(member => member.templateStepId))).toEqual(compat.steps.map(step => step.templateStepId));
});
it('internal failure wins over successful AI and targets the actual failing detail', () => {
  const r = run('internal-failed', 'failed'); r.steps[6]!.status = 'failed'; r.error = { code: 'OUTLINE', stepId: r.steps[6]!.stepId, message: 'actual check failure' };
  const stage = project(r).stages[1]!; expect(stage.status).toBe('failed'); expect(stage.preferredTemplateId).toBe('outline-check');
});
it('successful condition with skipped review work means optional review skipped', () => {
  const stage = project(run()).stages[5]!; expect(stage.status).toBe('skipped'); expect(stage.records.find(record => record.templateStepId === 'assessment-condition')?.status).toBe('succeeded');
});
it('mixed successful materialization and seeded AI preserve unknown preceding provenance', () => {
  const r = run(); r.steps[0]!.status = 'seeded'; r.steps[1]!.status = 'seeded';
  const stage = project(r).stages[0]!; expect(stage.status).toBe('succeeded'); expect(stage.seeded).toBe(true); expect(stage.source).toBe('example');
  r.steps[2]!.status = 'seeded'; r.contextSource = 'custom'; expect(project(r).stages[0]!.source).toBe('custom'); expect(project(r).stages[0]!.status).toBe('seeded');
});
it('starting at outline completes its actual AI and checks while preserving seeded input provenance', () => {
  const r = run(); r.startNodeId = 'course-outline'; r.steps.slice(0, 4).forEach(step => { step.status = 'seeded'; step.startedAt = null; });
  const stage = project(r).stages[1]!; expect(stage.status).toBe('succeeded'); expect(stage.seeded).toBe(true); expect(stage.source).toBe('example'); expect(stage.records.find(record => record.templateStepId === 'ai:course-outline')?.status).toBe('succeeded');
  expect(project(r).stages[0]!.status).toBe('seeded');
});
it('active internal work pulses its group without inventing an incoming business edge', () => {
  const r = run('active-internal', 'running'); r.activeStepId = r.steps[1]!.stepId; r.steps[0]!.status = 'succeeded'; r.steps[1]!.status = 'running'; r.activeEdgeId = preview.edges[0]!.edgeId;
  const result = project(r); expect(result.stages.filter(stage => stage.active).map(stage => stage.title)).toEqual(['课程设计']); expect(result.stages[0]!.preferredTemplateId).toBe('decode:course-contract'); expect(result.edges.some(edge => edge.active)).toBe(false);
});
it('cross-group animation comes only from the exact server edge and handoff evidence is retained', () => {
  const r = run('active-handoff', 'running'); r.steps[0]!.status = 'succeeded'; r.steps[3]!.status = 'running'; r.activeStepId = r.steps[3]!.stepId; r.activeEdgeId = preview.edges[2]!.edgeId;
  r.transitions = [{ eventId: 'actual-transition', seq: 1, edgeId: preview.edges[2]!.edgeId, fromStepId: r.steps[2]!.stepId, toStepId: r.steps[3]!.stepId, status: 'entered', at: 'actual-time', reason: null }];
  const edge = project(r).edges.find(item => item.active)!; expect(edge.from).toBe('course-design'); expect(edge.to).toBe('course-outline'); expect(edge.templateEdgeIds).toEqual([preview.edges[2]!.edgeId]); expect(edge.transitions[0]!.eventId).toBe('actual-transition');
});
it('interrupted recovered cursor retains real member and never animates', () => {
  const r = run('recovered', 'interrupted'); r.activeStepId = r.steps[17]!.stepId; r.steps[17]!.status = 'running'; r.steps.slice(18).forEach(step => { step.status = 'pending'; step.startedAt = null; });
  const result = project(r), stage = result.stages[4]!; expect(stage.status).toBe('interrupted'); expect(stage.preferredTemplateId).toBe('ai:activity-editor'); expect(result.stages.some(item => item.active)).toBe(false); expect(result.edges.some(edge => edge.active)).toBe(false);
});
it('missing run records leave a stage pending rather than treating known successes as completion', () => {
  const r = run(); r.steps = r.steps.filter(step => step.templateStepId !== 'outline-check'); expect(project(r).stages[1]!.status).toBe('pending');
});
