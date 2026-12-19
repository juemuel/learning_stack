import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { LearningService } from '../../src/modules/learning/learning-service.js';
import { registerLearningRoutes } from '../../src/modules/learning/learning-routes.js';
import { AdaptiveLearningService } from '../../src/modules/adaptive/adaptive-learning-service.js';
const end='2026-10-09T00:00:00.000Z';
function harness(){
 const blueprint={id:'v1',title:'完成版',purpose:'学习',order:0};
 const syllabus={readCourse:vi.fn(async()=>({})),readCurrentPointer:vi.fn(async()=>({syllabusRevisionId:'syl-one',revisionNumber:1})),readRevision:vi.fn(async()=>({content:{versionBlueprints:[blueprint]}}))};
 const learning={readProgress:vi.fn(async()=>({courseId:'course',syllabusRevisionId:'syl-one',completedBlueprintIds:['v1'],completedAt:{v1:end}})),findEndedSessionBySnapshot:vi.fn(),saveSession:vi.fn(),saveProgress:vi.fn()};
 const versions={listSnapshots:vi.fn(async()=>[]),readSnapshot:vi.fn(),fileSha256:vi.fn(),hasSnapshotAt:vi.fn(async()=>false)};
 const sessions = { listEndedSessionsForVersion: vi.fn(async () => (await Promise.all((await versions.listSnapshots()).map(id => learning.findEndedSessionBySnapshot("course", id)))).filter(Boolean)) };
 Object.assign(learning,sessions);
 const service=new LearningService({syllabus,learning,versions} as any);
 const catalog={getCourse:vi.fn(async()=>({versions:[{id:'v1',legacyAssets:[{id:'v1-lesson',kind:'lesson',label:'旧教材',versionId:'v1'}]}]}))};
 return {service,syllabus,learning,versions,catalog};
}
describe('completed version read-only details',()=>{
 it('uses only the matching legacy version without writes',async()=>{
  const h=harness();const result=await h.service.getCompletedVersionDetails('course','v1',h.catalog as any);
  expect(result.source).toBe('legacy-html');expect(result.activities).toEqual([]);expect(result.legacyAssets).toHaveLength(1);
  expect(h.learning.saveSession).not.toHaveBeenCalled();expect(h.learning.saveProgress).not.toHaveBeenCalled();
 });
 it('explicitly returns metadata-only when no original body exists',async()=>{
  const h=harness();expect((await h.service.getCompletedVersionDetails('course','v1')).source).toBe('metadata-only');
 });
 it('rejects unknown, incomplete and stale progress',async()=>{
  const h=harness();await expect(h.service.getCompletedVersionDetails('course','v2')).rejects.toMatchObject({status:404});
  h.learning.readProgress.mockResolvedValueOnce({...await h.learning.readProgress(),completedBlueprintIds:[]} as any);
  await expect(h.service.getCompletedVersionDetails('course','v1')).rejects.toMatchObject({code:'VERSION_LOCKED'});
  h.learning.readProgress.mockResolvedValueOnce({...await h.learning.readProgress(),syllabusRevisionId:'syl-old'} as any);
  await expect(h.service.getCompletedVersionDetails('course','v1')).rejects.toMatchObject({code:'SYLLABUS_CHANGED'});
 });
 it('reads the ended snapshot rather than a newer unlearned one; strips assessment data',async()=>{
  const h=harness();h.versions.listSnapshots.mockResolvedValue(['snap-old','snap-new']);
  h.learning.findEndedSessionBySnapshot.mockImplementation(async(_c,id)=>id==='snap-old'?{courseId:'course',syllabusRevisionId:'syl-one',blueprintId:'v1',snapshotId:id,learnerId:'default',endedAt:end,activityProgress:[{activityId:'a',state:'completed'}]}:null);
  h.versions.readSnapshot.mockResolvedValue({manifest:{metadata:{courseId:'course',syllabusRevisionId:'syl-one',versionBlueprintId:'v1',snapshotId:'snap-old',summaryForNextVersion:'真实摘要'},contentSha256:'c',questionsSha256:'q'},content:{activities:[{id:'a',title:'正文',purpose:'理解',contentBlocks:[],questionBindings:[{questionId:'secret'}],completionRule:{}}]},questions:{questions:[]}});
  h.versions.fileSha256.mockImplementation(async(_c,_s,_b,_id,file)=>file==='content'?'c':'q');
  const result=await h.service.getCompletedVersionDetails('course','v1');expect(result.source).toBe('version-snapshot');expect(result.summary).toBe('真实摘要');expect(Object.keys(result.activities[0]!)).toEqual(['id','title','purpose','contentBlocks']);
  expect(h.versions.readSnapshot).toHaveBeenCalledWith('course','syl-one','v1','snap-old');
 });
 it('fails closed for corrupt learned snapshots, never hiding corruption behind legacy HTML',async()=>{
  const h=harness();h.versions.listSnapshots.mockResolvedValue(['snap-old']);h.learning.findEndedSessionBySnapshot.mockResolvedValue({courseId:'course',syllabusRevisionId:'syl-one',blueprintId:'v1',snapshotId:'snap-old',learnerId:'default',endedAt:end});h.versions.readSnapshot.mockResolvedValue(null);
  await expect(h.service.getCompletedVersionDetails('course','v1',h.catalog as any)).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});expect(h.catalog.getCourse).not.toHaveBeenCalled();
 });
 it('serves a GET DTO without session or questions',async()=>{
  const h=harness();const app=Fastify();await registerLearningRoutes(app,h.service,undefined,h.catalog as any);
  const response=await app.inject('/api/courses/course/versions/v1/details');expect(response.statusCode).toBe(200);expect(response.json()).not.toHaveProperty('session');expect(response.json()).not.toHaveProperty('questions');await app.close();
 });
 it('rejects hash and ended-session identity mismatch',async()=>{
  const h=harness();h.versions.listSnapshots.mockResolvedValue(['snap-old']);
  h.learning.findEndedSessionBySnapshot.mockResolvedValue({courseId:'course',syllabusRevisionId:'syl-other',blueprintId:'v1',snapshotId:'snap-old',learnerId:'default',endedAt:end});
  await expect(h.service.getCompletedVersionDetails('course','v1')).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});
 });
 it('returns completed adaptive bodies and real summaries without questions or grading data',async()=>{
  const identity={courseId:'course',syllabusRevisionId:'syl-one',blueprintId:'v1',learnerId:'default'};
  const ref={slotId:'a',activitySnapshotId:'act-one',inputHash:'hash',jobId:'job-one'};
  const run={...identity,state:'completed',runId:'run-one',sessionId:'session-one',completionArchiveId:'archive-one',planId:'plan-one',activityRefs:[ref]};
  const session={...identity,sessionId:run.sessionId,runId:run.runId,endedAt:end,activityProgress:[{activityId:'a',state:'completed'}],attempts:[]};
  const archive={...identity,archiveId:run.completionArchiveId,runId:run.runId,sessionId:run.sessionId,planId:run.planId,endedAt:end,activityRefs:[ref],attemptIds:[]};
  const snapshot={identity,runId:run.runId,planId:run.planId,slotId:'a',provenance:{inputHash:'hash',jobId:'job-one'},activity:{id:'a',title:'真实正文',purpose:'理解',contentBlocks:[],questionBindings:[{questionId:'secret'}],completionRule:{}},teachingSummary:'真实教学摘要'};
  const store={findRun:vi.fn(async()=>run),readRun:vi.fn(async()=>run),readSession:vi.fn(async()=>session),readArchive:vi.fn(async()=>archive),readPlan:vi.fn(async()=>({identity,planId:run.planId,slots:[{slotId:'a'}]})),readActivity:vi.fn(async()=>snapshot),ensurePending:vi.fn(),saveRun:vi.fn(),saveSession:vi.fn()};
  const generation={scheduleBootstrap:vi.fn()};const service=new AdaptiveLearningService({store,generation,intents:{listPendingCompletionIntents:vi.fn(async()=>[])}} as any);
  const result=await service.getCompletedContent(identity as any,end);
  expect(result?.summary).toBe('真实教学摘要');expect(Object.keys(result!.activities[0]!)).toEqual(['id','title','purpose','contentBlocks']);
  expect(store.ensurePending).not.toHaveBeenCalled();expect(store.saveRun).not.toHaveBeenCalled();expect(store.saveSession).not.toHaveBeenCalled();expect(generation.scheduleBootstrap).not.toHaveBeenCalled();
  store.readArchive.mockResolvedValueOnce({...archive,attemptIds:['forged']} as any);
  await expect(service.getCompletedContent(identity as any,end)).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});
  store.readActivity.mockRejectedValueOnce(new Error('private path checksum failure'));
  await expect(service.getCompletedContent(identity as any,end)).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});
  await expect(service.getCompletedContent(identity as any,'2026-10-08T00:00:00.000Z')).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});
 });
 it('GET incomplete versions exposes a safe conflict without starting learning',async()=>{
  const h=harness();h.learning.readProgress.mockResolvedValue({...await h.learning.readProgress(),completedBlueprintIds:[]} as any);
  const app=Fastify();await registerLearningRoutes(app,h.service);const response=await app.inject('/api/courses/course/versions/v1/details');
  expect(response.statusCode).toBe(409);expect(response.json().code).toBe('VERSION_LOCKED');expect(h.learning.saveSession).not.toHaveBeenCalled();await app.close();
 }); it('fails closed when the entire learned snapshot directory is absent',async()=>{
  const taskRoot=await mkdtemp(join(tmpdir(),'completed-dangling-'));
  try {
    const h=harness();const learning=new LearningStore(join(taskRoot,'sessions'),join(taskRoot,'progress'));
    await learning.saveProgress({courseId:'course',syllabusRevisionId:'syl-one',completedBlueprintIds:['v1'],completedAt:{v1:end},updatedAt:end});
    await learning.saveSession({sessionId:'sess-1111111111111111',courseId:'course',syllabusRevisionId:'syl-one',blueprintId:'v1',snapshotId:'snap-1111111111111111',learnerId:'default',key:'test',requestHash:'hash',lastActivityId:'a',activityProgress:[{activityId:'a',state:'completed'}],attempts:[],startedAt:end,endedAt:end});
    // No snapshot directory exists: the real ended session still proves its required source.
    h.service.deps.learning=learning;h.versions.readSnapshot.mockResolvedValue(null);
    await expect(h.service.getCompletedVersionDetails('course','v1',h.catalog as any)).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});
    expect(h.catalog.getCourse).not.toHaveBeenCalled();
  } finally { await rm(taskRoot,{recursive:true,force:true}); }
 }); it('rejects contradictory multiple completed snapshots instead of choosing one',async()=>{
  const h=harness();h.versions.listSnapshots.mockResolvedValue(['snap-old','snap-other']);
  h.learning.findEndedSessionBySnapshot.mockImplementation(async(_c,id)=>({courseId:'course',syllabusRevisionId:'syl-one',blueprintId:'v1',snapshotId:id,learnerId:'default',endedAt:end,activityProgress:[{activityId:'a',state:'completed'}]}));
  h.versions.readSnapshot.mockImplementation(async(_c,_s,_b,id)=>({manifest:{metadata:{courseId:'course',syllabusRevisionId:'syl-one',versionBlueprintId:'v1',snapshotId:id,summaryForNextVersion:'摘要'},contentSha256:'c',questionsSha256:'q'},content:{activities:[{id:'a',title:'正文',purpose:'理解',contentBlocks:[]}]},questions:{questions:[]}}));
  h.versions.fileSha256.mockImplementation(async(_c,_s,_b,_id,file)=>file==='content'?'c':'q');
  await expect(h.service.getCompletedVersionDetails('course','v1',h.catalog as any)).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});expect(h.catalog.getCourse).not.toHaveBeenCalled();
 }); it('adaptive helper returns null without allocating or generating when no run exists',async()=>{
  const store={findRun:vi.fn(async()=>null),ensurePending:vi.fn()};const generation={scheduleBootstrap:vi.fn()};
  const service=new AdaptiveLearningService({store,generation} as any);
  expect(await service.getCompletedContent({courseId:'course',syllabusRevisionId:'syl-one',blueprintId:'v1',learnerId:'default'},end)).toBeNull();expect(store.ensurePending).not.toHaveBeenCalled();expect(generation.scheduleBootstrap).not.toHaveBeenCalled();
 });
});
