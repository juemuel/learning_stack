import {WorkbenchArchiveService} from './workbench-archive-service.js';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import {isDeepStrictEqual} from 'node:util';
import type {WorkbenchFlowListInput,WorkbenchFlowPage,WorkbenchFlowSummary,WorkbenchPublication,WorkbenchCourseOrigin,WorkbenchPublicationsResult} from '../../shared/workbench-library-contracts.js';
import {activitySnapshotManifestSchema,versionLearningRunSchema,versionTeachingPlanSchema,adaptiveSessionRecordSchema} from '../../shared/adaptive-contracts.js';
import {PromptFlowStore} from './prompt-flow-store.js';
import {WorkbenchCandidateStore,type PublishReservation} from './workbench-candidate-store.js';
import {PromptWorkbenchError} from './prompt-store.js';
import {contentHash} from './prompt-bundle.js';
import {optionalFlowJson} from './prompt-flow-transfer-config.js';
import {SyllabusStore} from '../syllabus/syllabus-store.js';
import {sha256Hex} from '../authoring/fs-utils.js';
import {WorkbenchCandidatePublisher} from './workbench-candidate-publisher.js';
import {CourseLock} from '../authoring/course-lock.js';

const flowIdPattern=/^flow-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const date=z.string().refine(s=>Number.isFinite(Date.parse(s)));
export const workbenchFlowListSchema=z.object({limit:z.number().int().min(1).max(100).optional(),cursor:z.string().min(1).max(2048).optional(),query:z.string().max(200).optional(),status:z.enum(['queued','running','succeeded','failed','interrupted']).optional(),archive:z.enum(['active','archived','all']).optional()}).strict();
const cursorSchema=z.object({v:z.literal(1),startedAt:date.nullable(),flowId:z.string().regex(flowIdPattern),filterHash:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
async function bytes(file:string):Promise<Buffer|null>{try{return await readFile(file);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}}
function invalid():never{throw new PromptWorkbenchError(400,'INVALID_LIBRARY_REQUEST','Invalid library pagination or filter');}
function before(a:{startedAt:string|null;flowId:string},b:{startedAt:string|null;flowId:string}){
 const at=a.startedAt===null?-Infinity:Date.parse(a.startedAt),bt=b.startedAt===null?-Infinity:Date.parse(b.startedAt);
 if(at!==bt)return at>bt?-1:1;
 return a.flowId===b.flowId?0:a.flowId>b.flowId?-1:1;
}
export interface WorkbenchLibraryServiceOptions {runtimeRoot:string;candidates?:WorkbenchCandidateStore;flows?:PromptFlowStore;}
export class WorkbenchLibraryService {
 readonly archiveService:WorkbenchArchiveService;
 private readonly flows:PromptFlowStore;private readonly candidates:WorkbenchCandidateStore;private readonly syllabus:SyllabusStore;private readonly publisher:WorkbenchCandidatePublisher;
 constructor(private readonly options:WorkbenchLibraryServiceOptions){
  this.flows=options.flows??new PromptFlowStore(join(options.runtimeRoot,'prompt-workbench','flows'));
  this.archiveService=new WorkbenchArchiveService(options.runtimeRoot,this.flows);
  this.candidates=options.candidates??new WorkbenchCandidateStore(join(options.runtimeRoot,'prompt-workbench','candidates'));
  this.syllabus=new SyllabusStore(join(options.runtimeRoot,'syllabus'),join(options.runtimeRoot,'versions'));
  this.publisher=new WorkbenchCandidatePublisher(options.runtimeRoot,this.candidates,new CourseLock());
 }
 private async target(r:PublishReservation):Promise<WorkbenchPublication['availability']>{
  if(r.state==='pending')return 'unknown';
  try{
   const result=r.result!,course=await this.syllabus.readCourse(result.courseId);
   if(!course)return 'missing';
   if(course.courseId!==result.courseId)return 'unknown';
   const manifest=await this.syllabus.readManifest(result.courseId,'rev-1');
   if(!manifest)return 'missing';
   const syllabusHash=await this.syllabus.contentSha256(result.courseId,'rev-1');
   if(syllabusHash===null)return 'missing';
   if(manifest.courseId!==result.courseId||manifest.syllabusRevisionId!==result.syllabusRevisionId||syllabusHash!==manifest.contentSha256)return 'unknown';
   const base=join(this.options.runtimeRoot,'adaptive',result.courseId,result.syllabusRevisionId,result.blueprintId,result.runId);
   const runRaw=await optionalFlowJson(join(base,'run.json')),snapshotRaw=await optionalFlowJson(join(base,'activities',result.activitySnapshotId,'manifest.json'));
   if(!runRaw||!snapshotRaw)return 'missing';
   const run=versionLearningRunSchema.parse(runRaw),snapshot=activitySnapshotManifestSchema.parse(snapshotRaw);
   if(run.courseId!==result.courseId||run.syllabusRevisionId!==result.syllabusRevisionId||run.blueprintId!==result.blueprintId||run.runId!==result.runId||run.planId!==r.planId||!run.activityRefs.some(ref=>ref.activitySnapshotId===result.activitySnapshotId)||snapshot.activitySnapshotId!==result.activitySnapshotId||snapshot.runId!==result.runId||snapshot.identity.courseId!==result.courseId||snapshot.identity.syllabusRevisionId!==result.syllabusRevisionId||snapshot.identity.blueprintId!==result.blueprintId)return 'unknown';
   const activityBase=join(base,'activities',result.activitySnapshotId),[content,questions,planRaw,sessionRaw]=await Promise.all([bytes(join(activityBase,'content.json')),bytes(join(activityBase,'questions.json')),optionalFlowJson(join(base,'plan.json')),optionalFlowJson(join(base,'session.json'))]);
   if(!content||!questions||!planRaw||!sessionRaw)return 'missing';
   if(sha256Hex(content)!==snapshot.contentSha256||sha256Hex(questions)!==snapshot.questionsSha256)return 'unknown';
   if(contentHash({activity:JSON.parse(content.toString('utf8')),questions:JSON.parse(questions.toString('utf8')),coveredGoals:snapshot.coveredGoals,teachingSummary:snapshot.teachingSummary})!==r.candidate.outputHash)return 'unknown';
   const plan=versionTeachingPlanSchema.parse(planRaw),session=adaptiveSessionRecordSchema.parse(sessionRaw);
   if(plan.planId!==r.planId||plan.identity.courseId!==result.courseId||plan.identity.syllabusRevisionId!==result.syllabusRevisionId||plan.identity.blueprintId!==result.blueprintId||session.courseId!==result.courseId||session.syllabusRevisionId!==result.syllabusRevisionId||session.blueprintId!==result.blueprintId||session.runId!==result.runId||session.sessionId!==run.sessionId)return 'unknown';
   const provenance=await optionalFlowJson<any>(join(this.options.runtimeRoot,'syllabus',result.courseId,'workbench-provenance.json'));
   if(!provenance)return 'missing';
   if(provenance.flowId!==r.candidate.flowId||provenance.outputHash!==r.candidate.outputHash||provenance.importRequestHash!==r.requestHash||!isDeepStrictEqual(provenance.flow,r.candidate.provenance)||provenance.identityMapping?.identity?.courseId!==result.courseId||provenance.identityMapping?.runId!==result.runId)return 'unknown';
   // Reuse the existing read-only verifier for full provenance, original plan/ref/job/input
   // integrity and immutable imported payload, while allowing later learning progress.
   if(!isDeepStrictEqual(await this.publisher.readPublished(r),result))return 'unknown';
   return 'available';
  }catch{return 'unknown';}
 }
 private async publicationIndex(){
  const scanned=await this.candidates.publicationRecords(),byFlow=new Map<string,WorkbenchPublication[]>();
  for(const r of scanned.records){
   const publication:WorkbenchPublication={flowId:r.candidate.flowId,outputHash:r.candidate.outputHash,title:r.title,createdAt:r.createdAt,state:r.state,result:r.result,availability:await this.target(r)};
   const rows=byFlow.get(publication.flowId)??[];rows.push(publication);byFlow.set(publication.flowId,rows);
  }
  for(const rows of byFlow.values())rows.sort((a,b)=>before({startedAt:a.createdAt,flowId:a.result?.courseId??a.outputHash},{startedAt:b.createdAt,flowId:b.result?.courseId??b.outputHash}));
  return {...scanned,byFlow};
 }
 async list(input:WorkbenchFlowListInput={}):Promise<WorkbenchFlowPage>{
  const parsed=workbenchFlowListSchema.safeParse(input);if(!parsed.success)invalid();
  const {limit=30,cursor,status,archive='active'}=parsed.data,query=parsed.data.query?.trim().toLocaleLowerCase()??'';
  const filterHash=contentHash({query,status:status??null,archive});let anchor:z.infer<typeof cursorSchema>|null=null;
  if(cursor){try{if(!/^[A-Za-z0-9_-]+$/.test(cursor))invalid();const bytes=Buffer.from(cursor,'base64url');if(bytes.toString('base64url')!==cursor)invalid();anchor=cursorSchema.parse(JSON.parse(bytes.toString('utf8')));if(anchor.filterHash!==filterHash)invalid();}catch{invalid();}}
  const index=await this.publicationIndex(),records:WorkbenchFlowSummary[]=[];
  for(const flowId of await this.flows.listIds()){
   const publications=index.byFlow.get(flowId)??[];
   let summary:WorkbenchFlowSummary={flowId,title:null,startedAt:null,status:'unavailable',flowKind:null,startNodeId:null,actualAICalls:null,source:null,publications,issue:null};
   try{
    const {run,snapshot}=await this.flows.compact(flowId),ref=snapshot.prepared.input.sourceRef;
    const frozen=ref?await this.candidates.source(ref):null;
    const source=frozen?{courseId:frozen.source.courseId,title:frozen.source.title,blueprintId:frozen.source.blueprintId}:null;
    const title=(snapshot.prepared.seed.userBrief?.trim()||source?.title||snapshot.prepared.context?.blueprint?.title||flowId).slice(0,200);
    summary={...summary,title,startedAt:run.startedAt,status:run.status,flowKind:run.flowKind,startNodeId:run.startNodeId,actualAICalls:run.actualAICalls,source};
   }catch{summary.issue='创作记录校验失败或不可读取';}
   if(index.issues.some(issue=>issue.flowId===null||issue.flowId===flowId))summary.issue=[summary.issue,'发布凭据校验失败；部分关联不可确认'].filter(Boolean).join('；');
   if(publications.some(p=>p.state==='completed'&&p.availability==='unknown'))summary.issue=[summary.issue,'部分正式课程校验失败，暂不可跳转'].filter(Boolean).join('；');
   const archiveState=await this.archiveService.read(flowId);
   summary={...summary,archived:archiveState.archived,archivedAt:archiveState.archivedAt};
   if(archiveState.issue)summary.issue=[summary.issue,archiveState.issue].filter(Boolean).join('；');
   records.push(summary);
  }
  const selected=records.filter(r=>(r.archived===null||archive==='all'||(archive==='archived'?r.archived===true:r.archived===false))&&(!status||r.status===status)&&(!query||[r.title,r.flowId,r.source?.title,r.source?.courseId,...r.publications.map(p=>p.title)].some(value=>value?.toLocaleLowerCase().includes(query)))).sort(before).filter(r=>!anchor||before(r,anchor)>0);
  const page=selected.slice(0,limit),last=page.at(-1);
  return {records:page,nextCursor:selected.length>limit&&last?Buffer.from(JSON.stringify({v:1,startedAt:last.startedAt,flowId:last.flowId,filterHash})).toString('base64url'):null};
 }
 async publications(flowId:string):Promise<WorkbenchPublicationsResult>{
  await this.flows.compact(flowId);const index=await this.publicationIndex();
  const issues=index.issues.some(issue=>issue.flowId===null||issue.flowId===flowId)?['发布凭据校验失败；部分关联不可确认']:[];
  const publications=index.byFlow.get(flowId)??[];
  if(publications.some(p=>p.state==='completed'&&p.availability==='unknown'))issues.push('部分正式课程校验失败，暂不可跳转');
  return {publications,issues};
 }
 async origin(courseId:string):Promise<WorkbenchCourseOrigin|null>{
  if(!/^[a-z0-9][a-z0-9-]{0,127}$/.test(courseId))return null;
  const index=await this.publicationIndex();
  const matches=[...index.byFlow.values()].flat().filter(p=>p.state==='completed'&&p.availability==='available'&&p.result?.courseId===courseId);
  if(matches.length!==1)return null;
  const publication=matches[0]!;
  try{await this.flows.compact(publication.flowId);}catch{return null;}
  return {courseId,flowId:publication.flowId,title:publication.title};
 }
}
