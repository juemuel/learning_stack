import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { createCourseId } from '../catalog/file-course-catalog.js';
import { CourseLock } from '../authoring/course-lock.js';
import { EventLog } from '../authoring/event-log.js';
import { atomicWriteJson } from '../authoring/fs-utils.js';
import { LearningStore } from '../learning/learning-store.js';
import { metaphysicsTeachingProfile } from './metaphysics-teaching-profile.js';
import { ContractStore } from './contract-store.js';
import { SyllabusStore } from './syllabus-store.js';
import { SyllabusService } from './syllabus-service.js';
export interface AdditionalLegacyAdaptiveImportOptions {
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
  learningBoundary: z.object({ purpose:z.string().min(1).max(300), notAdvice:z.array(z.string().min(1).max(300)), languageRule:z.string().min(1).max(300), privacyRule:z.string().min(1).max(300) }),
  versions: z.array(z.object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    title: z.string().min(1).max(200),
    goal: z.string().min(1).max(1000),
    topic: z.string().min(1).max(1000).optional(),
    knowledgeTags: z.array(z.string().min(1).max(100)).optional(),
    status: z.string(),
    completedAt: isoDate.optional()
  }).passthrough()).length(12)
}).superRefine((s, c) => {
  if (new Set(s.versions.map(v => v.id)).size !== s.versions.length)c.addIssue({
    code:'custom',
    message:'duplicate versions'
  });
for (const v of s.versions)if ((v.status === 'completed' || v.status === 'mastered') &&
    !v.completedAt)c.addIssue({
    code:'custom',
    message:'completed version missing completion date'
  });
});
const reportSchema = z.object({
  schemaVersion: z.literal(1),
  sourcePath:z.string(),
  sourceSummaryPath:z.string(),
  sourceSummarySha256:z.string().regex(/^[0-9a-f]{64}$/),
  historicalEvidence:z.object({sourcePath:z.string(), sourceSha256:z.string(), records:z.array(z.record(z.string(),z.unknown()))}).strict(),
  courseId: z.string(),
  sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
  sourceOrigin: z.literal('legacy-data'),
  syllabusContentSha256:z.string().regex(/^[0-9a-f]{64}$/),
  contractContentSha256:z.string().regex(/^[0-9a-f]{64}$/),
  syllabusRevisionId: z.string(),
  contractRevisionId: z.string(),
  blueprintIds: z.array(z.string()),
  completedBlueprintIds: z.array(z.string()),
  importedAt: z.string().datetime()
}).strict();
export type AdditionalLegacyAdaptiveImportReport = z.infer<typeof reportSchema>;
async function source(options: AdditionalLegacyAdaptiveImportOptions) {
  if (options.courseId !== 'chinese-metaphysics')throw new Error('Invalid course identity');
  const segments = options.courseId.split('--');
  if (segments.some(s => !s ||
    s === '.' ||
    s === '..') ||
    createCourseId(segments.join('/')) !== options.courseId)throw new Error('Invalid catalog identity');
  const bytes = await readFile(join(resolve(options.dataRoot), ...segments,'docs','course-state.json'));
  const state = sourceSchema.parse(JSON.parse(bytes.toString('utf8')));
  if (JSON.stringify(state.versions.map(v=>v.id)) !== JSON.stringify(Array.from({length:12},(_,i)=>`v${i+1}`))) throw new Error('Invalid twelve-version route');
  const summaryPath=join(resolve(options.dataRoot), ...segments,'docs','v1_summary.md');
  const summaryBytes=await readFile(summaryPath);
  const summaryHash=createHash('sha256').update(summaryBytes).digest('hex');
  const statePath=join(resolve(options.dataRoot), ...segments,'docs','course-state.json');
  const contract=metaphysicsTeachingProfile(state.learningBoundary, summaryBytes.toString('utf8'),summaryPath,summaryHash);
  return {
    state,summaryPath,summaryHash,statePath,contract,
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
export async function verifyAdditionalLegacyAdaptiveImport(options: AdditionalLegacyAdaptiveImportOptions): Promise<AdditionalLegacyAdaptiveImportReport>{
  const { state, hash, summaryPath, summaryHash, statePath, contract: expectedContract } = await source(options);
  const root = resolve(options.runtimeRoot);
  if (!(await lstat(root)).isDirectory() ||
    (await lstat(root)).isSymbolicLink())throw new Error('Invalid runtime directory');
  const report = reportSchema.parse(JSON.parse(await readFile(join(root,'legacy-imports',options.courseId+'.json'),'utf8')));
  if (report.courseId !== options.courseId ||
    report.sourceSha256 !== hash ||
    report.sourcePath !== statePath || report.sourceSummaryPath !== summaryPath || report.sourceSummarySha256 !== summaryHash ||
    JSON.stringify(report.historicalEvidence) !== JSON.stringify({sourcePath:statePath,sourceSha256:hash,records:state.versions.filter(v=>v.status==='completed'||v.status==='mastered')}) ||
    JSON.stringify(report.blueprintIds) !== JSON.stringify(state.versions.map(v => v.id)) ||
    JSON.stringify(report.completedBlueprintIds) !== JSON.stringify(state.versions.filter(v => (v.status === 'completed' || v.status === 'mastered')).map(v => v.id)))throw new Error('Import source or identity mismatch');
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
    current.manifest.contentSha256 !== report.syllabusContentSha256 ||
    contract.manifest.contentSha256 !== report.contractContentSha256 ||
    course.currentSyllabusRevisionId !== report.syllabusRevisionId ||
    current.content.runtimeMode !== 'adaptive-activity' ||
    current.content.contractRevisionId !== report.contractRevisionId ||
    current.manifest.contractRevisionId !== report.contractRevisionId ||
    contract.manifest.contractRevisionId !== report.contractRevisionId ||
    JSON.stringify(current.content.teachingNorms.learningDesign) !== JSON.stringify(contract.content.contract) ||
    !isDeepStrictEqual(contract.content.contract,expectedContract) ||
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
    course.courseId !== options.courseId || course.kind !== 'new' || course.createdAt !== report.importedAt ||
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
    !state.versions.filter(v => (v.status === 'completed' || v.status === 'mastered')).every(v => progress.completedBlueprintIds.includes(v.id) &&
    progress.completedAt[v.id] === v.completedAt))throw new Error('Invalid imported progress');
  return report;
}
export async function importAdditionalLegacyAdaptiveCourse(options: AdditionalLegacyAdaptiveImportOptions): Promise<AdditionalLegacyAdaptiveImportReport>{
  const root = resolve(options.runtimeRoot);
  const { state, hash, summaryPath, summaryHash, statePath, contract: expectedContract } = await source(options);
  const stat = await lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Invalid shared runtime directory');
  const reportPath=join(root,'legacy-imports',options.courseId+'.json');
  if (await exists(reportPath)) return verifyAdditionalLegacyAdaptiveImport(options);
  await assertCourseAbsent(root, options.courseId);
  const store = stores(root);
  const service = new SyllabusService({
    store: store.syllabus,
    contractStore: store.contract,
    generator: null,
    contractGenerator: null,
    lock: new CourseLock(),
    events: new EventLog(join(root,'authoring','events.jsonl')),
    quarantineRoot: join(root,'quarantine')
  });
  const now = new Date().toISOString();
  const created = await store.syllabus.createCourse({
    courseId: options.courseId,
    title: state.course,
    kind:'new',
    currentSyllabusRevisionId: null,
    createdAt: now
  });
  if (!created) throw new Error('Course appeared during import; refusing overwrite');
  const contract = expectedContract;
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
      languageStyle:'中文清晰讲解；传统符号学习，优先结构关系和非绝对化表达',
      learningDesign: contract,
      requiredContentSections: contract.contentPolicy.requiredSections,
      interactionRules: ['每步以虚构故事或实际问题引入，包含结构关系表、逐步例子、小实验、独立检查点、小结和理性边界。', 'v2先十干，再十二支、六十甲子及时间/季节/方位编码，再刑冲合害破；冻结完整路线，单步不强行全包。', '已显示例子不能泄漏新检查点答案，反馈必须根据真实作答；旧总结仅为历史背景，不生成新掌握证据。', '使用虚构案例，不请求出生信息、住址、户型或家庭资料；流派差异标注约定，不编造典籍出处。']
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
        professional: ['传统文化与象征性分析，不能替代现实证据、专业意见或重大决策'],
        safety: ['使用虚构案例，不请求出生信息、住址、户型或家庭资料；非绝对化表达，流派差异标注约定'],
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
  const completed = state.versions.filter(v => (v.status === 'completed' || v.status === 'mastered'));
  await store.learning.saveProgress({
    courseId: options.courseId,
    syllabusRevisionId: current.syllabusRevisionId,
    completedBlueprintIds: completed.map(v => v.id),
    completedAt: Object.fromEntries(completed.map(v => [v.id, v.completedAt!])),
    updatedAt: now
  });
  const report: AdditionalLegacyAdaptiveImportReport = {
    schemaVersion: 1,
    sourcePath:statePath, sourceSummaryPath:summaryPath,sourceSummarySha256:summaryHash,
    historicalEvidence:{sourcePath:statePath,sourceSha256:hash,records:state.versions.filter(v=>v.status==='completed'||v.status==='mastered')},
    courseId: options.courseId,
    sourceSha256: hash,
    sourceOrigin:'legacy-data',
    syllabusRevisionId: current.syllabusRevisionId,
    syllabusContentSha256: (await store.syllabus.readManifest(options.courseId,'rev-1'))!.contentSha256,
    contractContentSha256: (await store.contract.readCurrentRevision(options.courseId))!.manifest.contentSha256,
    contractRevisionId: approved.contractRevisionId,
    blueprintIds: state.versions.map(v => v.id),
    completedBlueprintIds: completed.map(v => v.id),
    importedAt: now
  };
  await mkdir(join(root,'legacy-imports'),{recursive:true});
  await atomicWriteJson(reportPath, report);
  return await verifyAdditionalLegacyAdaptiveImport(options);
}
async function exists(path: string): Promise<boolean> {
 try { await lstat(path); return true; } catch(error) { if((error as NodeJS.ErrnoException).code==='ENOENT')return false; throw error; }
}
/** Shared import runs offline: no generator, activation scheduler or recovery of conflicting partial state. */
async function assertCourseAbsent(root: string, courseId: string): Promise<void> {
 for (const path of [join(root,'syllabus',courseId), join(root,'versions',courseId), join(root,'adaptive',courseId), join(root,'learning','progress',courseId+'.json')]) {
  if(await exists(path)) throw new Error('Existing course artifacts without complete import report');
 }
 const sessionsRoot=join(root,'learning','sessions');
 if (await exists(sessionsRoot)) {
  for(const entry of await readdir(sessionsRoot,{withFileTypes:true})) {
   if(!entry.isFile()) throw new Error('Uninspectable learning session artifact');
   const record: unknown=JSON.parse(await readFile(join(sessionsRoot,entry.name),'utf8'));
   if(typeof record !== 'object' || record === null || !('courseId' in record) || typeof record.courseId !== 'string') throw new Error('Uninspectable learning session identity');
   if(record.courseId === courseId) throw new Error('Existing course sessions without complete import report');
  }
 }
 const eventPath=join(root,'authoring','events.jsonl');
 if (await exists(eventPath)) {
  for(const line of (await readFile(eventPath,'utf8')).split('\n').filter(line=>line.trim())) {
   const event: unknown=JSON.parse(line);
   if(typeof event !== 'object'||event===null||!('courseId' in event)||typeof event.courseId !== 'string') throw new Error('Uninspectable event identity');
   if(event.courseId===courseId) throw new Error('Existing course events without complete import report');
  }
 }
}
