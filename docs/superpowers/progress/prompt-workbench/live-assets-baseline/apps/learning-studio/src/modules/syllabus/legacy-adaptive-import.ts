import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rename } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { createCourseId } from '../catalog/file-course-catalog.js';
import { CourseLock } from '../authoring/course-lock.js';
import { EventLog } from '../authoring/event-log.js';
import { atomicWriteJson } from '../authoring/fs-utils.js';
import { LearningStore } from '../learning/learning-store.js';
import type { LearningDesignContract } from '../../shared/syllabus-contracts.js';
import { ContractStore } from './contract-store.js';
import { SyllabusStore } from './syllabus-store.js';
import { SyllabusService } from './syllabus-service.js';
export interface LegacyAdaptiveImportOptions {
  dataRoot: string;
  runtimeRoot: string;
  courseId: string
}
const isoDate = z.string().refine(value => {
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value))return false;
const date = new Date(value);
return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value.slice(0, 10);
},'invalid completion date');
const sourceSchema = z.object({
  course: z.string().min(1).max(200),
  versions: z.array(z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    title: z.string().min(1).max(200),
    goal: z.string().min(1).max(1000),
    topic: z.string().min(1).max(1000).optional(),
    knowledgeTags: z.array(z.string().min(1).max(100)).optional(),
    status: z.string(),
    completedAt: isoDate.optional()
  })).min(1)
}).superRefine((s, c) => {
  if (new Set(s.versions.map(v => v.id)).size !== s.versions.length)c.addIssue({
    code:'custom',
    message:'duplicate versions'
  });
for (const v of s.versions)if (v.status === 'completed' &&
    !v.completedAt)c.addIssue({
    code:'custom',
    message:'completed version missing completion date'
  });
});
const reportSchema = z.object({
  schemaVersion: z.literal(1),
  courseId: z.string(),
  sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
  sourceOrigin: z.literal('legacy-data'),
  syllabusRevisionId: z.string(),
  contractRevisionId: z.string(),
  blueprintIds: z.array(z.string()),
  completedBlueprintIds: z.array(z.string()),
  importedAt: z.string().datetime()
}).strict();
export type LegacyAdaptiveImportReport = z.infer<typeof reportSchema>;
async function source(options: LegacyAdaptiveImportOptions) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(options.courseId))throw new Error('Invalid course identity');
  const segments = options.courseId.split('--');
  if (segments.some(s => !s ||
    s === '.' ||
    s === '..') ||
    createCourseId(segments.join('/')) !== options.courseId)throw new Error('Invalid catalog identity');
  const bytes = await readFile(join(resolve(options.dataRoot), ...segments,'docs','course-state.json'));
  const state = sourceSchema.parse(JSON.parse(bytes.toString('utf8')));
  return {
    state,
    hash: createHash('sha256').update(bytes).digest('hex')
  };
}
function stores(root: string) {
  return {
    syllabus: new SyllabusStore(join(root,'syllabus'), join(root,'versions')),
    contract: new ContractStore(join(root,'syllabus')),
    learning: new LearningStore(join(root,'learning','sessions'), join(root,'learning','progress'))
  };
}
export async function verifyLegacyAdaptiveImport(options: LegacyAdaptiveImportOptions): Promise<LegacyAdaptiveImportReport>{
  const { state, hash } = await source(options);
  const root = resolve(options.runtimeRoot);
  if (!(await lstat(root)).isDirectory() ||
    (await lstat(root)).isSymbolicLink())throw new Error('Invalid runtime directory');
  const report = reportSchema.parse(JSON.parse(await readFile(join(root,'legacy-adaptive-import.json'),'utf8')));
  if (report.courseId !== options.courseId ||
    report.sourceSha256 !== hash ||
    JSON.stringify(report.blueprintIds) !== JSON.stringify(state.versions.map(v => v.id)) ||
    JSON.stringify(report.completedBlueprintIds) !== JSON.stringify(state.versions.filter(v => v.status === 'completed').map(v => v.id)))throw new Error('Import source or identity mismatch');
  const store = stores(root);
  const pointer = await store.syllabus.readCurrentPointer(options.courseId);
  const current = pointer.revisionNumber === null?null: await store.syllabus.readRevision(options.courseId,`rev-${pointer.revisionNumber}`);
  const contract = await store.contract.readCurrentRevision(options.courseId);
  const course = await store.syllabus.readCourse(options.courseId);
  if (!current ||
    !contract ||
    !course ||
    pointer.syllabusRevisionId !== report.syllabusRevisionId ||
    current.manifest.syllabusRevisionId !== report.syllabusRevisionId ||
    course.currentSyllabusRevisionId !== report.syllabusRevisionId ||
    current.content.runtimeMode !== 'adaptive-activity' ||
    current.content.contractRevisionId !== report.contractRevisionId ||
    current.manifest.contractRevisionId !== report.contractRevisionId ||
    contract.manifest.contractRevisionId !== report.contractRevisionId ||
    JSON.stringify(current.content.teachingNorms.learningDesign) !== JSON.stringify(contract.content.contract) ||
    JSON.stringify(current.content.versionBlueprints.map(v => [v.id, v.title, v.learningGoal])) !== JSON.stringify(state.versions.map(v => [v.id, v.title, v.goal])))throw new Error('Invalid activated import packages');
  const actualHash = await store.syllabus.contentSha256(options.courseId,`rev-${pointer.revisionNumber}`);
  const activation = current.manifest.activation;
  const events = await new EventLog(join(root,'authoring','events.jsonl')).readAll();
  const started = events.find(event => event.id === activation.eventId &&
    event.phase === 'started');
  const terminal = events.filter(event => event.id === activation.eventId &&
    event.phase !== 'started').at(-1);
  const result = z.object({
    syllabusRevisionId: z.string(),
    revisionNumber: z.number().int()
  }).safeParse(terminal?.result);
  if (actualHash !== current.manifest.contentSha256 ||
    JSON.stringify(pointer.activation) !== JSON.stringify(activation) ||
    course.courseId !== options.courseId ||
    course.title !== state.course ||
    current.manifest.courseId !== options.courseId ||
    current.manifest.courseTitle !== state.course ||
    current.manifest.revisionNumber !== pointer.revisionNumber ||
    current.manifest.revisionId !== `rev-${pointer.revisionNumber}` ||
    activation.targetSyllabusRevisionId !== report.syllabusRevisionId ||
    activation.key !== `legacy-activate-${hash}` ||
    !started ||
    !terminal ||
    terminal.phase !== 'completed' ||
    ![started, terminal].every(event => event.action === 'syllabus-activate' &&
    event.courseId === options.courseId &&
    event.key === activation.key &&
    event.requestHash === activation.requestHash &&
    event.targetSyllabusRevisionId === report.syllabusRevisionId) ||
    !result.success ||
    result.data.syllabusRevisionId !== report.syllabusRevisionId ||
    result.data.revisionNumber !== pointer.revisionNumber)throw new Error('Invalid import activation transaction or content hash');
  const progress = await store.learning.readProgress(options.courseId);
  if (!progress ||
    progress.courseId !== options.courseId ||
    progress.syllabusRevisionId !== report.syllabusRevisionId ||
    !Array.isArray(progress.completedBlueprintIds) ||
    new Set(progress.completedBlueprintIds).size !== progress.completedBlueprintIds.length ||
    !progress.completedBlueprintIds.every(id => report.blueprintIds.includes(id)) ||
    !progress.completedAt ||
    !isoDate.safeParse(progress.updatedAt).success ||
    !progress.completedBlueprintIds.every(id => isoDate.safeParse(progress.completedAt[id]).success) ||
    !state.versions.filter(v => v.status === 'completed').every(v => progress.completedBlueprintIds.includes(v.id) &&
    progress.completedAt[v.id] === v.completedAt))throw new Error('Invalid imported progress');
  return report;
}
function teachingContract(): LearningDesignContract{
  return {
    courseMode:'generic-course',
    learnerLevel:'基础入门并逐步进阶',
    competencyGoal:'解释各主题概念、计算原创问题并判断应用条件',
    competencyVerbs: ['解释',
    '计算',
    '判断'],
    progression: [{
      stage:'逐主题学习',
      purpose:'完成各版本目标并根据真实作答调整下一活动',
      expectedEvidence: ['独立迁移练习',
      '唯一原因判断与实际作答反馈']
    }],
    learningUnit: {
      label:'Activity',
      rationale:'版本按主题组织，每个活动承接先前真实学习证据',
      expectedScope:'每个活动聚焦当前目标，整版冻结路线覆盖全部版本范围'
    },
    assessment: {
      purpose:'检验本步独立迁移与因果理解',
      formats: ['short-answer',
      'single-choice'],
      relationshipPattern:'activity-end',
      feedbackMode:'actual-attempt-feedback'
    },
    contentPolicy: {
      requiredSections: ['概念讲解',
      '示例',
      '小实验',
      '小结'],
      optionalSections: ['跨步联系'],
      excludedSections: ['未提交检查点答案泄漏',
      '未经核实的考试权重和官方规则',
      '聊天运行指令'],
      loadRules: []
    },
    interactionPolicy: {
      pacing:'stepwise',
      attemptBeforeFeedback: true,
      progressionRule:'依据真实作答修复实际误区，同时完整教授当前目标；不臆造错误'
    },
    masteryPolicy: {
      completionEvidence: ['activity-completion'],
      masteryEvidence: ['independent-transfer',
      'explicit-review'],
      reviewTrigger:'incorrect-or-low-confidence',
      promotionRule:'completion-does-not-imply-mastery'
    },
    grounding: {
      userSources: ['旧课程已记录的版本标题、目标和主题范围'],
      authorityBoundary:'旧元数据为导入配置，不是AI教学正文，也不是已核验官方规则或投资建议；使用原创解释和练习',
      freshnessRequirement:'年份、准则、考试规则等变化事项在教学前核实，不继承未核实权重'
    }
  };
}
export async function importLegacyAdaptiveCourse(options: LegacyAdaptiveImportOptions): Promise<LegacyAdaptiveImportReport>{
  const root = resolve(options.runtimeRoot);
  const { state, hash } = await source(options);
  try{
    await lstat(root);
    return await verifyLegacyAdaptiveImport(options);
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')throw error;
    /* Only a nonexistent destination may be imported. */try{
      await lstat(root);
      throw new Error('Existing runtime missing import report');
    }
    catch (check) {
      if ((check as NodeJS.ErrnoException).code !== 'ENOENT')throw check;
    }
  }
  await mkdir(dirname(root), {
    recursive: true
  });
  const staging = await mkdtemp(join(dirname(root),`.cfa-import-${randomUUID()}-`));
  const store = stores(staging);
  const service = new SyllabusService({
    store: store.syllabus,
    contractStore: store.contract,
    generator: null,
    contractGenerator: null,
    lock: new CourseLock(),
    events: new EventLog(join(staging,'authoring','events.jsonl')),
    quarantineRoot: join(staging,'quarantine')
  });
  const now = new Date().toISOString();
  await store.syllabus.createCourse({
    courseId: options.courseId,
    title: state.course,
    kind:'new',
    currentSyllabusRevisionId: null,
    createdAt: now
  });
  const contract = teachingContract();
  await store.contract.writeDraft(options.courseId, {
    courseId: options.courseId,
    seed: {
      seed:`导入现有课程：${state.course}`,
      source:'user',
      references: []
    },
    draftRevision: 0,
    contract,
    assumptions: [{
      key:'source-origin',
      value:'旧课程元数据配置，非AI生成正文',
      source:'legacy-data',
      confidence:'high',
      userCorrectionImpact:'syllabus-wide'
    }],
    evidence: [{
      rulePath:'competencyGoal',
      source:'legacy-data',
      note:'来源版本目标及批准的通用教学规范'
    }],
    unresolved: [],
    updatedAt: now
  });
  const approved = await service.approveContract(options.courseId, {
    expectedDraftRevision: 0
  },`legacy-contract-${hash}`);
  await store.syllabus.writeDraft(options.courseId, {
    courseId: options.courseId,
    title: state.course,
    description:'由旧课程元数据导入的完整主题路线；内容在学习时逐Activity真实生成。',
    userBrief:`延续${state.course}，保留完整版本目标和范围。`,
    references: [],
    draftRevision: 0,
    updatedAt: now,
    contractRevisionId: approved.contractRevisionId,
    teachingNorms: {
      languageStyle:'中文清晰讲解，保留必要英文术语；原始元数据导入配置',
      learningDesign: contract,
      requiredContentSections: contract.contentPolicy.requiredSections,
      interactionRules: ['每个活动只满足当前目标的适用教学要求，不强制整版全部要求落在每个活动。',
      'v2先讲货币时间价值：PV/FV含义、单位、条件与双向一期代入；再讲复利：逐期基数、前期利息再生息、指数重复因子、公平单利比较与可观察参数实验；随后收益率、统计和概率按完整目标冻结合理路线。',
      '检查点使用独立参数及唯一因果题，不在讲解或其他同时显示的题中泄漏答案；反馈须基于真实作答。',
      '有前误区时承接实际题干、选项含义与反馈，修复误区并完整展开本步新目标；完成不等于长期掌握。']
    },
    versionBlueprints: state.versions.map(v => ({
      id: v.id,
      title: v.title,
      introduction: v.topic ?? v.title,
      learningGoal: v.goal,
      scope: [v.topic ?? v.title,
      ...(v.knowledgeTags ?? [])].join('；'),
      estimatedStudyTime:'按实际Activity路线和学习节奏确定',
      boundaries: {
        professional: ['课程用于概念训练和原创练习，不构成投资建议'],
        safety: [],
        copyright: ['使用原创解释和练习，不复制官方教材或题库']
      }
    }))
  });
  const activated = await service.activate(options.courseId, {
    expectedCurrentSyllabusRevisionId: null,
    expectedDraftRevision: 0,
    runtimeMode:'adaptive-activity'
  },`legacy-activate-${hash}`);
  const current = activated.overview.current;
  if (!current)throw new Error('Activation did not publish a syllabus');
  const completed = state.versions.filter(v => v.status === 'completed');
  await store.learning.saveProgress({
    courseId: options.courseId,
    syllabusRevisionId: current.syllabusRevisionId,
    completedBlueprintIds: completed.map(v => v.id),
    completedAt: Object.fromEntries(completed.map(v => [v.id, v.completedAt!])),
    updatedAt: now
  });
  const report: LegacyAdaptiveImportReport = {
    schemaVersion: 1,
    courseId: options.courseId,
    sourceSha256: hash,
    sourceOrigin:'legacy-data',
    syllabusRevisionId: current.syllabusRevisionId,
    contractRevisionId: approved.contractRevisionId,
    blueprintIds: state.versions.map(v => v.id),
    completedBlueprintIds: completed.map(v => v.id),
    importedAt: now
  };
  await atomicWriteJson(join(staging,'legacy-adaptive-import.json'), report);
  await verifyLegacyAdaptiveImport({
    ...options,
    runtimeRoot: staging
  });
  try{
    await lstat(root);
    throw new Error('Destination appeared during import; refusing overwrite');
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')throw error;
  }
  await rename(staging, root);
  return await verifyLegacyAdaptiveImport(options);
}
