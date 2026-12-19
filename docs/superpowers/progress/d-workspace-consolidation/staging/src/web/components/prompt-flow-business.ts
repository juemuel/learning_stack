import type { FlowEdgeTemplate, FlowRun, FlowStepRecord, FlowStepTemplate, StepStatus } from '../../shared/prompt-flow-contracts.js';
export type BusinessStage = { id: string; title: string; description: string; members: FlowStepTemplate[]; records: FlowStepRecord[]; status: StepStatus | 'interrupted'; preferredTemplateId: string; active: boolean; seeded: boolean; source: 'example' | 'custom' | null };
export type BusinessEdge = { from: string; to: string; templateEdgeIds: string[]; active: boolean; transitions: FlowRun['transitions'] };
const nodeNames: Record<string, string> = { 'course-contract': '课程设计', 'learning-design': '学习设计', 'course-outline': '课程大纲', 'activity-plan': '活动规划', 'activity-draft': '活动起草', 'activity-editor': '教学编辑', 'activity-assessment': '题目复核', 'version-content': '版本创作' };
const actionNames: Record<string, string> = { 'contract-materialize-and-gate': '整理并检查课程设计', 'learning-design-materialize': '整理学习设计', 'outline-input-transfer': '准备大纲输入', 'outline-check': '检查大纲结构', 'version-select': '选择目标版本', 'plan-context-transfer': '准备规划上下文', 'plan-gate': '检查活动规划', 'slot-select': '选择当前活动', 'activity-context-transfer': '准备活动上下文', 'draft-diagnostics': '检查初稿并标记修订问题', 'assessment-condition': '判断是否需要题目复核', 'assessment-conservation': '检查题目修订范围', 'activity-normalize': '整理活动产物', 'activity-final-gate': '检查本次活动结果', 'compat-payload-and-gate': '整理并检查版本产物' };
export const businessNodeLabel = (nodeId: string) => nodeNames[nodeId] ?? nodeId;
export function internalActionLabel(templateId: string): string {
  if (templateId.startsWith('ai:')) return `${businessNodeLabel(templateId.slice(3))}生成`;
  if (templateId.startsWith('decode:')) { const id = templateId.slice(7); return id === 'activity-draft' ? '整理初稿响应' : `整理${businessNodeLabel(id)}响应`; }
  return actionNames[templateId] ?? '内部处理';
}
type Definition = { id: string; title: string; description: string; ids: string[] };
const pair = (id: string) => [`ai:${id}`, `decode:${id}`];
const adaptive: Definition[] = [
  { id: 'course-design', title: '课程设计', description: '明确课程目标与教学要求', ids: [...pair('course-contract'), 'contract-materialize-and-gate'] },
  { id: 'course-outline', title: '课程大纲', description: '形成课程大纲并选择目标版本', ids: ['outline-input-transfer', ...pair('course-outline'), 'outline-check', 'version-select'] },
  { id: 'activity-plan', title: '活动规划', description: '规划所选版本的活动顺序', ids: ['plan-context-transfer', ...pair('activity-plan'), 'plan-gate', 'slot-select'] },
  { id: 'activity-draft', title: '活动起草', description: '生成当前活动初稿，交编辑器修订', ids: ['activity-context-transfer', ...pair('activity-draft'), 'draft-diagnostics'] },
  { id: 'activity-editor', title: '教学编辑', description: '修订初稿中的教学内容与结构', ids: pair('activity-editor') },
  { id: 'activity-assessment', title: '题目复核', description: '按需复核并修订题目', ids: ['assessment-condition', ...pair('activity-assessment'), 'assessment-conservation'] },
  { id: 'activity-final', title: '活动定稿', description: '整理并检查本次试跑结果，尚未发布', ids: ['activity-normalize', 'activity-final-gate'] },
];
const compat: Definition[] = [
  { id: 'learning-design', title: '学习设计', description: '明确学习目标与教学要求', ids: [...pair('learning-design'), 'learning-design-materialize'] },
  adaptive[1]!,
  { id: 'version-content', title: '版本创作', description: '生成并整理所选版本的内容', ids: ['plan-context-transfer', ...pair('version-content'), 'compat-payload-and-gate'] },
];
export const businessStageStatusLabel: Record<BusinessStage['status'], string> = { pending: '待执行', running: '进行中', succeeded: '已执行', failed: '失败', skipped: '按需跳过', seeded: '使用前置输入', interrupted: '已中断' };
/** Display-only groups. Member template and execution identities are never replaced. */
export function projectBusinessFlow(steps: FlowStepTemplate[], edges: FlowEdgeTemplate[], run: FlowRun | null): { stages: BusinessStage[]; edges: BusinessEdge[] } {
  const definitions = steps.some(step => step.templateStepId === 'ai:learning-design') ? compat : adaptive;
  const running = run?.status === 'running' || run?.status === 'queued';
  const cursorId = run?.activeStepId ?? run?.error?.stepId ?? (run?.status === 'interrupted' ? [...run.steps].reverse().find(step => step.startedAt !== null)?.stepId : null);
  const stages = definitions.map(definition => {
    const members = steps.filter(step => definition.ids.includes(step.templateStepId));
    const records = members.flatMap(member => run?.steps.filter(record => record.templateStepId === member.templateStepId) ?? []);
    const failed = records.find(record => record.status === 'failed') ?? (run?.status === 'failed' ? records.find(record => record.stepId === run.error?.stepId) : undefined);
    const cursor = records.find(record => record.stepId === cursorId), active = !!running && records.some(record => record.stepId === run?.activeStepId);
    const seeded = records.some(record => record.status === 'seeded');
    const reviewWork = records.filter(record => record.kind !== 'condition');
    let status: BusinessStage['status'] = 'pending';
    if (failed) status = 'failed';
    else if (run?.status === 'interrupted' && cursor) status = 'interrupted';
    else if (active || running && records.some(record => record.status === 'running')) status = 'running';
    else if (records.length === members.length && records.length > 0) {
      if (definition.id === 'activity-assessment' && reviewWork.length > 0 && reviewWork.every(record => record.status === 'skipped')) status = 'skipped';
      else if (records.every(record => record.status === 'skipped')) status = 'skipped';
      else if (records.every(record => record.status === 'succeeded' || record.status === 'seeded' || record.status === 'skipped')) status = records.some(record => record.status === 'succeeded') ? 'succeeded' : 'seeded';
    }
    const completedFinal = definition.id === "activity-final" && status === "succeeded" ? records.find(record => record.templateStepId === "activity-final-gate" && record.status === "succeeded") : undefined;
    const preferredTemplateId = failed?.templateStepId ?? cursor?.templateStepId ?? completedFinal?.templateStepId ?? members.find(member => member.kind === 'ai')?.templateStepId ?? members[0]?.templateStepId ?? '';
    return { id: definition.id, title: definition.title, description: definition.description, members, records, status, preferredTemplateId, active, seeded, source: seeded ? run?.contextSource ?? null : null };
  }).filter(stage => stage.members.length > 0);
  const owners = new Map(stages.flatMap(stage => stage.members.map(member => [member.templateStepId, stage.id] as const)));
  const groupedEdges: BusinessEdge[] = [];
  for (const edge of edges) {
    const from = owners.get(edge.fromTemplateStepId), to = owners.get(edge.toTemplateStepId);
    if (!from || !to || from === to) continue;
    let group = groupedEdges.find(item => item.from === from && item.to === to);
    if (!group) { group = { from, to, templateEdgeIds: [], active: false, transitions: [] }; groupedEdges.push(group); }
    group.templateEdgeIds.push(edge.edgeId);
    group.active ||= !!running && run?.activeEdgeId === edge.edgeId;
    group.transitions.push(...run?.transitions.filter(transition => transition.edgeId === edge.edgeId) ?? []);
  }
  return { stages, edges: groupedEdges };
}
