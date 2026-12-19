import { encodeKnowledgePointTag } from "./knowledge-point-tag-codec.js";
import { safeAdaptiveFailure } from "./adaptive-failure-diagnostics.js";
import type { AdaptiveNormalizationChange, AdaptiveRawCaptureMetadata } from "./adaptive-generator.js";
import { adaptiveJobSchema, evidenceRecordSchema, type AdaptiveJob, type FrozenJobInput, type EvidenceRecord } from "./adaptive-server-contracts.js";
import { adaptiveJobIdSchema, evidenceIdSchema } from "../../shared/adaptive-contracts.js";
import { randomUUID } from "node:crypto";
import { mkdir,readdir,readFile,writeFile,rm } from "node:fs/promises";
import { join } from "node:path";
import {
 runIdentitySchema,runIdSchema,adaptiveSessionIdSchema,activitySnapshotIdSchema,archiveIdSchema,
 versionLearningRunSchema,adaptiveSessionRecordSchema,versionTeachingPlanSchema,activitySnapshotSchema,
 activitySnapshotManifestSchema,completionArchiveSchema,
 type RunIdentity,type VersionLearningRun,type AdaptiveSessionRecord,type VersionTeachingPlan,
 type ActivitySnapshot,type CompletionArchive
} from "../../shared/adaptive-contracts.js";
import { sha256Hex,renameWithRetry } from "../authoring/fs-utils.js";
const id=(prefix:string)=>prefix+"-"+randomUUID().replaceAll("-","").slice(0,16);
const bytes=(value:unknown)=>Buffer.from(JSON.stringify(value,null,2),"utf8");
/** Readers/Windows scanners may briefly hold the destination; bounded rename retry preserves atomicity. */
async function adaptiveAtomicWriteJson(file: string, value: unknown): Promise<void> {
 const temporary = file + "." + randomUUID() + ".tmp";
 await writeFile(temporary, bytes(value));
 try { await renameWithRetry(temporary, file); }
 catch (error) { await rm(temporary, { force: true }); throw error; }
}

const sameIdentity=(a:RunIdentity,b:RunIdentity)=>a.courseId===b.courseId&&a.syllabusRevisionId===b.syllabusRevisionId&&a.blueprintId===b.blueprintId&&a.learnerId===b.learnerId;
async function fileBytes(file:string):Promise<Buffer|null>{
 try{return await readFile(file);}catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return null;throw error;}
}
async function dirs(dir:string):Promise<string[]>{
 try{return (await readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()).map(e=>e.name);}
 catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return [];throw error;}
}
async function immutableJson(file:string,value:unknown):Promise<void>{
 const expected=bytes(value),existing=await fileBytes(file);
 if(existing!==null){if(!existing.equals(expected))throw new Error("immutable content conflict");return;}
 await mkdir(join(file,".."),{recursive:true});await adaptiveAtomicWriteJson(file,value);
}
/** runtimeRoot/adaptive holds isolated runs. Mutations require the shared course lock. */
export class AdaptiveStore {
 readonly adaptiveRoot:string;
 // Positive paths only; payloads and validation are always read fresh from disk.
 private readonly runPaths=new Map<string,string>();
 private readonly sessionPaths=new Map<string,string>();
 private readonly jobPaths=new Map<string,string>();
 constructor(readonly runtimeRoot:string){this.adaptiveRoot=join(runtimeRoot,"adaptive");}
 private identityDir(identity:RunIdentity):string{
  const valid=runIdentitySchema.parse({courseId:identity.courseId,syllabusRevisionId:identity.syllabusRevisionId,blueprintId:identity.blueprintId,learnerId:identity.learnerId});
  return join(this.adaptiveRoot,valid.courseId,valid.syllabusRevisionId,valid.blueprintId);
 }
 private async runDirs():Promise<string[]>{
  const result:string[]=[];
  for(const course of await dirs(this.adaptiveRoot)){
   if(!/^[a-z0-9][a-z0-9-]*$/.test(course))continue;
   for(const revision of await dirs(join(this.adaptiveRoot,course))){
    if(!/^syl-[a-z0-9]{1,40}$/.test(revision))continue;
    for(const blueprint of await dirs(join(this.adaptiveRoot,course,revision))){
     if(!/^[a-z0-9][a-z0-9-]*$/.test(blueprint))continue;
     const base=join(this.adaptiveRoot,course,revision,blueprint);
     for(const run of await dirs(base))if(runIdSchema.safeParse(run).success)result.push(join(base,run));
    }
   }
  }
  return result;
 }
 private async runAt(dir:string):Promise<VersionLearningRun>{
  const raw=await fileBytes(join(dir,"run.json"));if(raw===null)throw new Error("adaptive run requires recovery");
  const run=versionLearningRunSchema.parse(JSON.parse(raw.toString("utf8")));
  if(join(this.identityDir(run),run.runId)!==dir)throw new Error("adaptive run identity mismatch");
  return run;
 }
 private async locateRun(runId:string):Promise<{dir:string;run:VersionLearningRun}|null>{
  runIdSchema.parse(runId);
  const known=this.runPaths.get(runId);
  if(known!==undefined)return {dir:known,run:await this.runAt(known)};
  for(const dir of await this.runDirs()){if(!dir.endsWith(runId))continue;const run=await this.runAt(dir);this.runPaths.set(runId,dir);return {dir,run};}
  return null;
 }
 private async requireRun(runId:string){const found=await this.locateRun(runId);if(found===null)throw new Error("adaptive run not found");return found;}
 async ensurePending(identity:RunIdentity):Promise<{run:VersionLearningRun;session:AdaptiveSessionRecord;created:boolean}>{
  const parsed=runIdentitySchema.parse(identity),base=this.identityDir(parsed);
  for(const runId of await dirs(base)){
   if(!runIdSchema.safeParse(runId).success)continue;
   const run=await this.runAt(join(base,runId)),session=await this.readSession(run.sessionId);
   if(session===null)throw new Error("pending session requires recovery");
   return {run,session,created:false};
  }
  const runId=id("run"),sessionId=id("sess"),createdAt=new Date().toISOString();
  const run=versionLearningRunSchema.parse({...parsed,runId,sessionId,runtimeMode:"adaptive-activity",state:"pending",planId:null,activityRefs:[],completionArchiveId:null,createdAt});
  const session=adaptiveSessionRecordSchema.parse({...parsed,runId,sessionId,runtimeMode:"adaptive-activity",lastActivityId:null,activityProgress:[],attempts:[],startedAt:null,endedAt:null});
  await mkdir(base,{recursive:true});const stage=join(base,".pending-"+runId);await mkdir(stage);
  try{await adaptiveAtomicWriteJson(join(stage,"run.json"),run);await adaptiveAtomicWriteJson(join(stage,"session.json"),session);await renameWithRetry(stage,join(base,runId));}
  catch(error){await rm(stage,{recursive:true,force:true});throw error;}
  const published=join(base,runId);this.runPaths.set(runId,published);this.sessionPaths.set(sessionId,published);
  return {run,session,created:true};
 }
 async readRun(runId:string):Promise<VersionLearningRun|null>{return (await this.locateRun(runId))?.run??null;}
 async saveRun(run:VersionLearningRun):Promise<void>{
  const parsed=versionLearningRunSchema.parse(run),existing=await this.requireRun(parsed.runId);
  if(!sameIdentity(parsed,existing.run)||parsed.sessionId!==existing.run.sessionId||parsed.createdAt!==existing.run.createdAt)throw new Error("immutable run identity mismatch");
  await adaptiveAtomicWriteJson(join(existing.dir,"run.json"),parsed);
 }
 private async sessionAt(dir:string,sessionId:string,run:VersionLearningRun):Promise<AdaptiveSessionRecord>{
  if(run.sessionId!==sessionId)throw new Error("adaptive session identity mismatch");
  const raw=await fileBytes(join(dir,"session.json"));if(raw===null)throw new Error("adaptive session requires recovery");
  const session=adaptiveSessionRecordSchema.parse(JSON.parse(raw.toString("utf8")));
  if(!sameIdentity(session,run)||session.runId!==run.runId||session.sessionId!==run.sessionId||session.attempts.some(a=>a.runId!==run.runId))throw new Error("adaptive session identity mismatch");
  this.sessionPaths.set(sessionId,dir);return session;
 }
 async readSession(sessionId:string):Promise<AdaptiveSessionRecord|null>{
  adaptiveSessionIdSchema.parse(sessionId);
  const known=this.sessionPaths.get(sessionId);
  if(known!==undefined)return this.sessionAt(known,sessionId,await this.runAt(known));
  for(const dir of await this.runDirs()){
   const run=await this.runAt(dir);if(run.sessionId!==sessionId)continue;
   return this.sessionAt(dir,sessionId,run);
  }
  return null;
 }
 async saveSession(session:AdaptiveSessionRecord):Promise<void>{
  const parsed=adaptiveSessionRecordSchema.parse(session),existing=await this.readSession(parsed.sessionId);
  if(existing===null||!sameIdentity(parsed,existing)||parsed.runId!==existing.runId||parsed.attempts.some(a=>a.runId!==parsed.runId))throw new Error("immutable session identity mismatch");
  const {dir}=await this.requireRun(parsed.runId);await adaptiveAtomicWriteJson(join(dir,"session.json"),parsed);
 }
 async readPlan(runId:string):Promise<VersionTeachingPlan|null>{
  const {dir,run}=await this.requireRun(runId),raw=await fileBytes(join(dir,"plan.json"));if(raw===null)return null;
  const plan=versionTeachingPlanSchema.parse(JSON.parse(raw.toString("utf8")));
  if(!sameIdentity(plan.identity,run)||(run.planId!==null&&run.planId!==plan.planId))throw new Error("plan identity mismatch");
  return plan;
 }
 async writePlan(runId:string,plan:VersionTeachingPlan):Promise<void>{
  const parsed=versionTeachingPlanSchema.parse(plan),{dir,run}=await this.requireRun(runId);
  if(!sameIdentity(parsed.identity,run)||(run.planId!==null&&run.planId!==parsed.planId))throw new Error("plan identity mismatch");
  await immutableJson(join(dir,"plan.json"),parsed);
 }
 async readActivity(runId:string,snapshotId:string):Promise<ActivitySnapshot|null>{
  activitySnapshotIdSchema.parse(snapshotId);const {dir,run}=await this.requireRun(runId),target=join(dir,"activities",snapshotId);
  const raw=await fileBytes(join(target,"manifest.json"));
  if(raw===null){
   for(const other of await this.runDirs())if(other!==dir&&(await fileBytes(join(other,"activities",snapshotId,"manifest.json")))!==null)throw new Error("activity source belongs to another run");
   if((await dirs(join(dir,"activities"))).includes(snapshotId))throw new Error("incomplete activity candidate");
   return null;
  }
  const manifest=activitySnapshotManifestSchema.parse(JSON.parse(raw.toString("utf8")));
  const content=await fileBytes(join(target,"content.json")),questions=await fileBytes(join(target,"questions.json"));
  if(content===null||questions===null||sha256Hex(content)!==manifest.contentSha256||sha256Hex(questions)!==manifest.questionsSha256)throw new Error("activity SHA integrity mismatch");
  const {schemaVersion:_,contentSha256:__,questionsSha256:___,...metadata}=manifest;
  const snapshot=activitySnapshotSchema.parse({...metadata,activity:JSON.parse(content.toString("utf8")),questions:JSON.parse(questions.toString("utf8"))});
  if(!sameIdentity(snapshot.identity,run)||snapshot.runId!==runId||snapshot.activitySnapshotId!==snapshotId||(run.planId!==null&&snapshot.planId!==run.planId))throw new Error("activity identity mismatch");
  return snapshot;
 }
 async writeActivityCandidate(snapshot:ActivitySnapshot):Promise<void>{
  const parsed=activitySnapshotSchema.parse(snapshot),{dir,run}=await this.requireRun(parsed.runId);
  if(!sameIdentity(parsed.identity,run)||(run.planId!==null&&parsed.planId!==run.planId))throw new Error("activity identity mismatch");
  const existing=await this.readActivity(parsed.runId,parsed.activitySnapshotId);
  if(existing!==null){if(!bytes(existing).equals(bytes(parsed)))throw new Error("immutable activity conflict");return;}
  const base=join(dir,"activities"),target=join(base,parsed.activitySnapshotId),stage=join(base,".candidate-"+id("stage"));
  await mkdir(base,{recursive:true});await mkdir(stage);
  const {activity,questions,...metadata}=parsed,contentBytes=bytes(activity),questionsBytes=bytes(questions);
  const manifest=activitySnapshotManifestSchema.parse({...metadata,schemaVersion:1,contentSha256:sha256Hex(contentBytes),questionsSha256:sha256Hex(questionsBytes)});
  try{await writeFile(join(stage,"content.json"),contentBytes);await writeFile(join(stage,"questions.json"),questionsBytes);await writeFile(join(stage,"manifest.json"),bytes(manifest));await renameWithRetry(stage,target);}
  catch(error){await rm(stage,{recursive:true,force:true});throw error;}
 }
 async readArchive(runId:string,archiveId:string):Promise<CompletionArchive|null>{
  archiveIdSchema.parse(archiveId);const {dir,run}=await this.requireRun(runId),raw=await fileBytes(join(dir,"archives",archiveId+".json"));if(raw===null)return null;
  const archive=completionArchiveSchema.parse(JSON.parse(raw.toString("utf8")));
  if(!sameIdentity(archive,run)||archive.runId!==runId||archive.archiveId!==archiveId||archive.sessionId!==run.sessionId||(run.planId!==null&&archive.planId!==run.planId))throw new Error("archive identity mismatch");
  return archive;
 }
 async writeArchive(archive:CompletionArchive):Promise<void>{
  const parsed=completionArchiveSchema.parse(archive),{dir,run}=await this.requireRun(parsed.runId);
  if(!sameIdentity(parsed,run)||parsed.sessionId!==run.sessionId||(run.planId!==null&&parsed.planId!==run.planId))throw new Error("archive identity mismatch");
  await immutableJson(join(dir,"archives",parsed.archiveId+".json"),parsed);
 }

 async listRuns(): Promise<VersionLearningRun[]> {
  return Promise.all((await this.runDirs()).map(dir => this.runAt(dir)));
 }
 async findRun(identity: RunIdentity): Promise<VersionLearningRun | null> {
  return (await this.listRuns()).find(run => sameIdentity(run, identity)) ?? null;
 }
 async listJobs(runId: string): Promise<AdaptiveJob[]> {
  const { dir } = await this.requireRun(runId);
  let entries: string[];
  try { entries = await readdir(join(dir, "jobs")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  const jobs: AdaptiveJob[] = [];
  for (const entry of entries.sort()) {
   if (!adaptiveJobIdSchema.safeParse(entry.replace(/\.json$/, "")).success) continue;
   const job = await this.readJob(entry.replace(/\.json$/, ""));
   if (job) jobs.push(job);
  }
  return jobs.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.kind === "plan" ? -1 : b.kind === "plan" ? 1 : 0));
 }
 private async jobAt(dir:string,jobId:string):Promise<AdaptiveJob|null>{
  const raw=await fileBytes(join(dir,"jobs",jobId+".json"));if(raw===null)return null;
  const job=adaptiveJobSchema.parse(JSON.parse(raw.toString("utf8"))),run=await this.runAt(dir);
  if(job.jobId!==jobId||job.runId!==run.runId||!sameIdentity(job.identity,run))throw new Error("job identity mismatch");
  this.jobPaths.set(jobId,dir);return job;
 }
 async readJob(jobId: string): Promise<AdaptiveJob | null> {
  adaptiveJobIdSchema.parse(jobId);
  const known=this.jobPaths.get(jobId);
  if(known!==undefined){
   const job=await this.jobAt(known,jobId);if(job!==null)return job;
   this.jobPaths.delete(jobId);
  }
  for(const dir of await this.runDirs()){
   const job=await this.jobAt(dir,jobId);if(job!==null)return job;
  }
  return null;
 }
 async saveJob(job: AdaptiveJob): Promise<void> {
  const parsed = adaptiveJobSchema.parse(job);
  const { dir, run } = await this.requireRun(parsed.runId);
  if (!sameIdentity(parsed.identity, run)) throw new Error("job identity mismatch");
  const existing = await this.readJob(parsed.jobId);
  if (existing && (existing.runId !== parsed.runId || existing.kind !== parsed.kind || existing.slotId !== parsed.slotId || existing.inputHash !== parsed.inputHash || existing.candidatePlanId !== parsed.candidatePlanId || existing.candidateSnapshotId !== parsed.candidateSnapshotId)) throw new Error("immutable job identity mismatch");
  await mkdir(join(dir, "jobs"), { recursive: true });
  await adaptiveAtomicWriteJson(join(dir, "jobs", parsed.jobId + ".json"), parsed);
  this.jobPaths.set(parsed.jobId,dir);
 }
 async writeInput(job: AdaptiveJob, input: FrozenJobInput): Promise<void> {
  adaptiveJobSchema.parse(job);
  const { dir } = await this.requireRun(job.runId);
  if (input.kind !== job.kind || !sameIdentity(input.context.identity, job.identity) || sha256Hex(Buffer.from(JSON.stringify(input))) !== job.inputHash) throw new Error("input identity mismatch");
  await immutableJson(join(dir, "inputs", job.jobId + ".json"), input);
 }
 async readInput(jobId: string): Promise<FrozenJobInput> {
  const job = await this.readJob(jobId);
  if (!job) throw new Error("job not found");
  const { dir } = await this.requireRun(job.runId);
  const raw = await fileBytes(join(dir, "inputs", jobId + ".json"));
  if (!raw) throw new Error("frozen input missing");
  const input = JSON.parse(raw.toString("utf8")) as FrozenJobInput;
  if (input.kind !== job.kind || !sameIdentity(input.context.identity, job.identity) || sha256Hex(Buffer.from(JSON.stringify(input))) !== job.inputHash) throw new Error("input hash mismatch");
  return input;
 }
 async writeEvidence(evidence: EvidenceRecord): Promise<void> {
  const parsed = evidenceRecordSchema.parse(evidence);
  const { dir, run } = await this.requireRun(parsed.runId);
  if (parsed.sessionId !== run.sessionId || !run.activityRefs.some(ref => ref.activitySnapshotId === parsed.activitySnapshotId && ref.slotId === parsed.activityId)) throw new Error("evidence source mismatch");
  await immutableJson(join(dir, "evidence", parsed.evidenceId + ".json"), parsed);
 }
 async readEvidence(runId: string, evidenceId: string): Promise<EvidenceRecord | null> {
  evidenceIdSchema.parse(evidenceId);
  const { dir, run } = await this.requireRun(runId);
  const raw = await fileBytes(join(dir, "evidence", evidenceId + ".json"));
  if (!raw) return null;
  const evidence = evidenceRecordSchema.parse(JSON.parse(raw.toString("utf8")));
  if (evidence.evidenceId !== evidenceId || evidence.runId !== runId || evidence.sessionId !== run.sessionId) throw new Error("evidence identity mismatch");
  return evidence;
 }
 async captureFailure(jobId: string, attemptNo: number, error: unknown, elapsedMs: number): Promise<void> {
  adaptiveJobIdSchema.parse(jobId);
  if (!Number.isInteger(attemptNo) || attemptNo < 1) throw new Error("invalid diagnostic attempt");
  const dir = join(this.runtimeRoot, "adaptive-diagnostics", jobId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const diagnostic = { jobId, attemptNo, ...safeAdaptiveFailure(error, elapsedMs) };
  await writeFile(join(dir, attemptNo + ".failure.json"), bytes(diagnostic), { mode: 0o600, flag: "wx" });
 }
 async captureRaw(jobId: string, attemptNo: number, text: string, metadata?: AdaptiveRawCaptureMetadata & { inputHash: string }): Promise<void> {
  adaptiveJobIdSchema.parse(jobId);
  if (!Number.isInteger(attemptNo) || attemptNo < 1) throw new Error("invalid diagnostic attempt");
  if (metadata !== undefined && (!metadata || !(metadata.pipelineVersion === "adaptive-ai-editor-v1" && (metadata.phase === "draft" || metadata.phase === "final") || metadata.pipelineVersion === "adaptive-ai-assessment-v2" && (metadata.phase === "draft" || metadata.phase === "editor" || metadata.phase === "final")) ||
    typeof metadata.requestHash !== "string" || !/^[a-f0-9]{64}$/.test(metadata.requestHash) || typeof metadata.inputHash !== "string" || !/^[a-f0-9]{64}$/.test(metadata.inputHash))) throw new Error("invalid diagnostic metadata");
  const stem = attemptNo + (metadata?.phase === "draft" ? ".draft" : metadata?.phase === "editor" ? ".editor" : "");
  const limit = 1024 * 1024;
  const raw = Buffer.from(text, "utf8");
  const dir = join(this.runtimeRoot, "adaptive-diagnostics", jobId);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const truncated = raw.length > limit;
  let end = Math.min(limit, raw.length);
  if (truncated) while (end > 0 && (raw[end]! & 0xc0) === 0x80) end--;
  const prefix = raw.subarray(0, end);
  await writeFile(join(dir, stem + ".txt"), prefix, { mode: 0o600, flag: "wx" });
  // rawHash identifies the saved bytes, including the complete UTF-8 prefix when truncated.
  const audit = { truncated, originalBytes: raw.length, savedBytes: prefix.length,
    ...(metadata ? { jobId, attemptNo, phase: metadata.phase, inputHash: metadata.inputHash, requestHash: metadata.requestHash, rawHash: sha256Hex(prefix), pipelineVersion: metadata.pipelineVersion } : {}) };
  await writeFile(join(dir, stem + ".json"), bytes(audit), { mode: 0o600, flag: "wx" });
  if (truncated) throw new Error("RAW_RESPONSE_TOO_LARGE");
 }
 async captureNormalization(jobId: string, attemptNo: number, changes: AdaptiveNormalizationChange[]): Promise<void> {
  adaptiveJobIdSchema.parse(jobId);
  if (!Number.isInteger(attemptNo) || attemptNo < 1) throw new Error("invalid diagnostic attempt");
  const validChange = (change: AdaptiveNormalizationChange): boolean => {
   if (!change || typeof change !== "object" || Object.keys(change).length !== 3 || typeof change.path !== "string") return false;
   const flag = /^questions\[(0|[1-9]\d{0,2})\]\.aiEnhanceFeedback$/.exec(change.path);
   if (flag) return Number(flag[1]) < 500 && change.from === "missing" && change.to === false;
   const tag = /^questions\[(0|[1-9]\d{0,2})\]\.knowledgePointIds\[(0|[1-9]\d?)\]$/.exec(change.path);
   if (!tag || Number(tag[1]) >= 500 || typeof change.from !== "string" || typeof change.to !== "string" || change.from === change.to) return false;
   try { return encodeKnowledgePointTag(change.from, change.path) === change.to; } catch { return false; }
  };
  if (!Array.isArray(changes) || changes.length > 500 || changes.some(change => !validChange(change))) throw new Error("invalid normalization changes");
  const dir = join(this.runtimeRoot, "adaptive-diagnostics", jobId);
  if (!await fileBytes(join(dir, attemptNo + ".txt"))) throw new Error("normalization requires preserved raw response");
  await writeFile(join(dir, attemptNo + ".normalization.json"), JSON.stringify({ ruleVersion: changes.some(change => typeof change.to === "string") ? "adaptive-mechanical-metadata-v2" : "adaptive-short-answer-no-ai-default-v1", changes }, null, 2), { mode: 0o600, flag: "wx" });
 }
}
