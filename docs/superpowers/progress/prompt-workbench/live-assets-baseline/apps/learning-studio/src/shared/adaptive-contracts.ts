import { z } from "zod";
import { activitySchema, questionSchema } from "./version-contracts.js";
import type { SyllabusRevisionContent } from "./syllabus-contracts.js";
import type { LearningAttemptRecord } from "./learning-contracts.js";
import type { Activity } from "./version-contracts.js";
import type { SanitizedQuestion } from "./question-judging.js";
export const runtimeModeSchema = z.enum(["version-snapshot", "adaptive-activity"]);
export type RuntimeMode = z.infer<typeof runtimeModeSchema>;
export function runtimeModeOf(content: SyllabusRevisionContent): RuntimeMode { return runtimeModeSchema.parse(content.runtimeMode ?? "version-snapshot"); }
const slug=z.string().min(1).max(64).regex(/^[a-z0-9][a-z0-9-]*$/);
const stableId=z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const opaque=(prefix:string)=>z.string().regex(new RegExp("^"+prefix+"-[0-9a-f]{16}$"));
export const runIdSchema=opaque("run"),adaptiveSessionIdSchema=opaque("sess"),planIdSchema=opaque("plan"),activitySnapshotIdSchema=opaque("act-snap"),adaptiveJobIdSchema=opaque("adapt-job"),archiveIdSchema=opaque("archive"),evidenceIdSchema=opaque("evidence"),intentIdSchema=opaque("intent");
export const adaptiveHashSchema=z.string().regex(/^[0-9a-f]{64}$/);
export const runIdentitySchema=z.object({courseId:slug,syllabusRevisionId:z.string().regex(/^syl-[a-z0-9]{1,40}$/),blueprintId:slug,learnerId:z.literal("default")}).strict();
export type RunIdentity=z.infer<typeof runIdentitySchema>;
export const contentSourceSchema=z.discriminatedUnion("kind",[
 z.object({kind:z.literal("version-snapshot"),snapshotId:opaque("snap")}).strict(),
 z.object({kind:z.literal("activity-snapshot"),runId:runIdSchema,activitySnapshotId:activitySnapshotIdSchema}).strict()
]);
export type ContentSource=z.infer<typeof contentSourceSchema>;
export const activityRefSchema=z.object({slotId:stableId,activitySnapshotId:activitySnapshotIdSchema,inputHash:adaptiveHashSchema,jobId:adaptiveJobIdSchema}).strict();
export type ActivityRef=z.infer<typeof activityRefSchema>;
export const adaptiveJobStatusSchema=z.enum(["not-started","queued","running","succeeded","failed","recovery-required"]);
export type AdaptiveJobStatus=z.infer<typeof adaptiveJobStatusSchema>;
export const slotSchema=z.object({slotId:stableId,order:z.number().int().min(0),title:z.string().min(1).max(200),goal:z.string().min(1).max(4000),dependsOn:z.array(stableId),requiredCoverage:z.array(z.string().min(1)),requiredSections:z.array(z.string().min(1))}).strict();
export type Slot=z.infer<typeof slotSchema>;
export const versionTeachingPlanSchema=z.object({planId:planIdSchema,identity:runIdentitySchema,slots:z.array(slotSchema).min(1),requiredCoverage:z.array(z.string().min(1)),inputHash:adaptiveHashSchema,generatedAt:z.string().datetime()}).strict().superRefine((plan,ctx)=>{
 const ids=new Set<string>(),orders=new Set<number>();
 plan.slots.forEach((slot,i)=>{
  if(ids.has(slot.slotId)||orders.has(slot.order))ctx.addIssue({code:"custom",path:["slots",i],message:"duplicate slot identity or order"});
  if(slot.dependsOn.some(id=>!ids.has(id)))ctx.addIssue({code:"custom",path:["slots",i,"dependsOn"],message:"dependencies must precede slot"});
  ids.add(slot.slotId);orders.add(slot.order);
 });
});
export type VersionTeachingPlan=z.infer<typeof versionTeachingPlanSchema>;
export const versionLearningRunSchema=runIdentitySchema.extend({runId:runIdSchema,sessionId:adaptiveSessionIdSchema,runtimeMode:z.literal("adaptive-activity"),state:z.enum(["pending","active","completing","completed","recovery-required"]),planId:planIdSchema.nullable(),activityRefs:z.array(activityRefSchema),completionArchiveId:archiveIdSchema.nullable(),createdAt:z.string().datetime()}).strict();
export type VersionLearningRun=z.infer<typeof versionLearningRunSchema>;
export const adaptiveAttemptRecordSchema=z.object({attemptId:opaque("att"),bindingId:stableId,questionId:stableId,activityId:stableId,result:z.enum(["correct","incorrect","self-checked","recalled"]),submittedAt:z.string().datetime(),judgedBy:z.enum(["rule","ai"]).optional(),runId:runIdSchema,activitySnapshotId:activitySnapshotIdSchema,evidenceId:evidenceIdSchema}).strict();
export type AdaptiveAttemptRecord=z.infer<typeof adaptiveAttemptRecordSchema>;
export const adaptiveSessionRecordSchema=runIdentitySchema.extend({sessionId:adaptiveSessionIdSchema,runId:runIdSchema,runtimeMode:z.literal("adaptive-activity"),lastActivityId:stableId.nullable(),activityProgress:z.array(z.object({activityId:stableId,state:z.enum(["not-started","in-progress","completed"])}).strict()),attempts:z.array(adaptiveAttemptRecordSchema),startedAt:z.string().datetime().nullable(),endedAt:z.string().datetime().nullable()}).strict();
export type AdaptiveSessionRecord=z.infer<typeof adaptiveSessionRecordSchema>;
const activitySnapshotBaseSchema=z.object({
 activitySnapshotId:activitySnapshotIdSchema,identity:runIdentitySchema,runId:runIdSchema,planId:planIdSchema,slotId:stableId,activity:activitySchema,questions:z.array(questionSchema),coveredGoals:z.array(z.string().min(1)),teachingSummary:z.string().min(1).max(20000),
 provenance:z.object({jobId:adaptiveJobIdSchema,inputHash:adaptiveHashSchema,strategy:z.string().min(1),generatedAt:z.string().datetime(),validation:z.object({gateVersion:z.string().min(1),structural:z.literal("passed"),semantic:z.enum(["passed","not-run"]),checkedAt:z.string().datetime()}).strict()}).strict()
}).strict();
export const activitySnapshotSchema=activitySnapshotBaseSchema.superRefine((snapshot,ctx)=>{
 if(snapshot.slotId!==snapshot.activity.id)ctx.addIssue({code:"custom",path:["slotId"],message:"slotId must equal activity.id"});
 const questionIds=new Set(snapshot.questions.map(q=>q.id));
 if(questionIds.size!==snapshot.questions.length)ctx.addIssue({code:"custom",path:["questions"],message:"duplicate question id"});
 if(snapshot.activity.questionBindings.some(b=>!questionIds.has(b.questionId)))ctx.addIssue({code:"custom",path:["activity","questionBindings"],message:"missing bound question"});
});
export type ActivitySnapshot=z.infer<typeof activitySnapshotSchema>;
export const activitySnapshotManifestSchema=activitySnapshotBaseSchema.omit({activity:true,questions:true}).extend({schemaVersion:z.literal(1),contentSha256:adaptiveHashSchema,questionsSha256:adaptiveHashSchema});
export type ActivitySnapshotManifest=z.infer<typeof activitySnapshotManifestSchema>;
export const completionArchiveSchema=runIdentitySchema.extend({archiveId:archiveIdSchema,runId:runIdSchema,sessionId:adaptiveSessionIdSchema,planId:planIdSchema,activityRefs:z.array(activityRefSchema),coveredGoals:z.array(z.string().min(1)),attemptIds:z.array(opaque("att")),endedAt:z.string().datetime()}).strict();
export type CompletionArchive=z.infer<typeof completionArchiveSchema>;
/** Safe learning DTO: adaptive evidence/source fields are stripped from attempts. */
export type AdaptiveLearningView={
 runtimeMode:"adaptive-activity";session:Pick<AdaptiveSessionRecord,"sessionId"|"runId"|"lastActivityId"|"activityProgress"|"endedAt"> & {attempts:LearningAttemptRecord[]};
 /** Optional for historical clients; only a safe status, never the completion intent. */
 completion?:{status:"not-started"|"pending"|"completed"};
 activities:Activity[];questions:SanitizedQuestion[];
 activitySources:Array<{activityId:string;source:Extract<ContentSource,{kind:"activity-snapshot"}>}>;
 slots:Array<{slotId:string;title:string;state:"not-started"|"in-progress"|"completed";ready:boolean}>;
 generation:{status:AdaptiveJobStatus;jobId?:string;slotId?:string;errorCode?:string};
};
