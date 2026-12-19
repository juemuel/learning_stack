import { z } from "zod";
import type { PromptNodeId } from "../../shared/prompt-contracts.js";
import { courseSeedSchema, contractDraftRecordSchema, outlineDraftSchema, userReferencesSchema, versionBlueprintSchema } from "../syllabus/syllabus-schema.js";
import { learningDesignContractSchema, teachingNormsSchema } from "../syllabus/teaching-norms.js";
import { slotSchema, contentSourceSchema } from "../../shared/adaptive-contracts.js";
import { activitySchema, questionSchema } from "../../shared/version-contracts.js";
import { evidenceRecordSchema } from "../adaptive/adaptive-server-contracts.js";

const text=z.string().min(1);
const strings=z.array(text);
// Workbench identities are explicit examples or supplied context, not runtime store keys.
const identitySchema=z.object({courseId:text,syllabusRevisionId:text,blueprintId:text,learnerId:text});
const planContextSchema=z.object({identity:identitySchema,contractRevisionId:text,learningDesign:learningDesignContractSchema,teachingNorms:teachingNormsSchema,blueprint:versionBlueprintSchema,previousSummaries:z.array(z.string())});
const planSchema=z.object({planId:text,identity:identitySchema,slots:z.array(slotSchema).min(1),requiredCoverage:strings,inputHash:z.string().regex(/^[a-f0-9]{64}$/),generatedAt:z.string().datetime()});
const sanitizedEvidenceQuestionSchema=z.object({id:text,type:text,prompt:text,choices:z.array(z.object({id:text,text:text})).optional()});
const activityContextSchema=planContextSchema.extend({
 runId:text,plan:planSchema,slot:slotSchema,
 history:z.array(z.object({source:contentSourceSchema,summary:z.string(),coveredGoals:strings})),
 evidence:z.array(evidenceRecordSchema.extend({question:sanitizedEvidenceQuestionSchema.optional()})),
 evidenceState:z.enum(["known","unknown"]),remainingLoadBudget:z.record(z.string(),z.number().nullable())
});
const editedSchema=z.object({activity:activitySchema,questions:z.array(questionSchema),coveredGoals:strings,teachingSummary:text});
// Draft intentionally remains repairable: missing completionRule or invalid questions
// are input to the editor, not reasons to demand an already accepted final payload.
const repairableDraftSchema=z.record(z.string(),z.unknown()).refine(value=>Object.keys(value).length>0,"requires a nonempty draft object to repair");
const originalRequestSchema=z.object({system:text,user:text,providerThinking:z.boolean().optional()});
const draftDiagnosticsSchema=z.object({scope:z.literal("local-structure-only"),semantic:z.literal("not-run"),publishedSnapshotsChecked:z.literal(0),ok:z.boolean(),errorCode:z.enum(["SCHEMA_FAILED","QUALITY_GATE_FAILED"]).optional(),issues:z.array(z.string()).optional()});
function issuePaths(issues:readonly z.core.$ZodIssue[],path:string):string[]{return issues.flatMap(issue=>issue.code==="invalid_union"?issue.errors.flatMap(errors=>issuePaths(errors,[path,...issue.path].join("."))):[[path,...issue.path].join(".")+": "+issue.message]);}
function check(schema:z.ZodType,value:unknown,path:string):void {
 const result=schema.safeParse(value);
 if(!result.success)throw new Error(issuePaths(result.error.issues,path).join("; "));
}
/** Workbench input boundary only. Does not normalize or change production compiler tolerance. */
export function validateCustomPromptContext(nodeId:PromptNodeId,context:unknown):void {
 const root=z.record(z.string(),z.unknown());check(root,context,"context");
 const input=context as Record<string,unknown>;
 switch(nodeId){
 case "course-contract":
  check(z.object({courseId:text,draftRevision:z.number().int().min(0),seed:courseSeedSchema.extend({source:z.literal("user").optional()}),current:contractDraftRecordSchema.optional(),feedback:z.string().optional()}),input,"context");return;
 case "learning-design":
  check(z.object({userBrief:text,references:userReferencesSchema,current:learningDesignContractSchema.nullable(),feedback:z.string().optional()}),input,"context");return;
 case "course-outline":
  check(z.object({userBrief:text,base:outlineDraftSchema.nullable(),references:userReferencesSchema.optional(),feedback:z.string().optional()}),input,"context");
  if(input.contract!==undefined&&input.contract!==null)check(learningDesignContractSchema,input.contract,"context.contract");
  else check(learningDesignContractSchema,input.approvedContract,"context.approvedContract");return;
 case "version-content":
  check(z.object({blueprint:versionBlueprintSchema,learningDesign:learningDesignContractSchema,teachingNorms:teachingNormsSchema,contractRevisionId:text.optional(),previousSummaries:z.array(z.string())}),input,"context");return;
 case "activity-plan":check(planContextSchema,input,"context");return;
 case "activity-draft":check(activityContextSchema,input,"context");return;
 case "answer-judge":
  check(z.object({prompt:text,answer:z.string(),acceptedValues:z.array(z.string()),languageStyle:z.string().optional()}),input,"context");return;
 case "activity-editor":case "activity-assessment":{
  check(originalRequestSchema,input.originalRequest,"context.originalRequest");
  let frozen:unknown;try{frozen=JSON.parse((input.originalRequest as {user:string}).user);}catch{throw new Error("context.originalRequest.user: requires complete JSON activity context");}
  check(activityContextSchema,frozen,"context.originalRequest.user");
  if(nodeId==="activity-editor"){
   check(repairableDraftSchema,input.draft,"context.draft");
   if(input.draftDiagnostics!==undefined)check(draftDiagnosticsSchema,input.draftDiagnostics,"context.draftDiagnostics");
  }else check(editedSchema,input.edited,"context.edited");
  return;
 }
 }
}
