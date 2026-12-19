import type { ActivityContext, GeneratedActivity, PlanContext } from "../modules/adaptive/adaptive-generator.js";
import type { ContractDraftRecord, OutlineDraft, UserReference } from "./syllabus-contracts.js";
import type { VersionTeachingPlan } from "./adaptive-contracts.js";
import type { FlowValidation } from "./prompt-flow-contracts.js";
export interface WorkbenchCourseSource { courseId:string; title:string; available:boolean; reason:string|null; versions:Array<{blueprintId:string;title:string}>; }
export interface WorkbenchSourceInfo {courseId:string;title:string;syllabusRevisionId:string;contractRevisionId:string;blueprintId:string;excludedVersionIds:string[];}
export interface WorkbenchCandidateCourse {contractDraft:ContractDraftRecord;outline:OutlineDraft;userBrief:string;references:UserReference[];}
export interface FrozenWorkbenchSource {sourceRef:string;source:WorkbenchSourceInfo;startContext:PlanContext;derivedOutline:OutlineDraft;course:WorkbenchCandidateCourse;brief:string;}
export interface WorkbenchFreezeInput {courseId:string;blueprintId:string;brief?:string;}
export interface WorkbenchCandidate {provenance:{finalStepId:string;promptHash:string;transferHash:string;executionHash:string;steps:Array<{stepId:string;templateStepId:string;inputHash:string|null;outputHash:string|null;requestHash:string|null;responseHash:string|null}>};flowId:string;outputHash:string;activityPayload:GeneratedActivity;context:ActivityContext;plan:VersionTeachingPlan;source:WorkbenchSourceInfo|null;course:WorkbenchCandidateCourse|null;validation:FlowValidation;publication:{eligible:boolean;reasons:string[]};}
export interface WorkbenchPublishInput {clientRequestId:string;expectedOutputHash:string;title:string;}
export interface WorkbenchPublishResult {courseId:string;syllabusRevisionId:string;blueprintId:string;runId:string;activitySnapshotId:string;courseUrl:string;}
