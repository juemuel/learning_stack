import { compactPromptRequest } from "./compact-request-layout.js";
import type { PromptNodeId } from "../../shared/prompt-contracts.js";
import type { PromptSnapshot } from "./prompt-bundle.js";
import { AcceptedLayout, DevelopmentLayout, type DraftDiagnostics } from "./adaptive-request-layouts.js";
import { contractRequest, designRequest, outlineRequest, versionRequest, judgeRequest } from "./core-request-layouts.js";
import type { ContractGenerateInput } from "../syllabus/contract-generator.js";
import type { LearningDesignGenerateInput } from "../syllabus/learning-design-generator.js";
import type { OutlineGenerateInput } from "../syllabus/outline-generator.js";
import type { VersionGenerationContext } from "../generation/version-generator.js";
import type { AnswerJudgeInput } from "../learning/answer-judge.js";
import type { PlanContext, ActivityContext } from "../adaptive/adaptive-generator.js";
import type { LearningDesignContract } from "../../shared/syllabus-contracts.js";
import type { AIGatewayRequest } from "../ai/ai-gateway.js";
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Node context must be an object");return value as Record<string,unknown>;}
function string(o:Record<string,unknown>,k:string){if(typeof o[k]!=="string")throw new Error("Node context requires string "+k);}
function array(o:Record<string,unknown>,k:string){if(!Array.isArray(o[k]))throw new Error("Node context requires array "+k);}
function plan(o:Record<string,unknown>){const identity=object(o.identity);for(const key of ["courseId","syllabusRevisionId","blueprintId","learnerId"])string(identity,key);string(o,"contractRevisionId");const design=object(o.learningDesign);string(design,"courseMode");array(design,"progression");array(object(design.assessment),"formats");object(o.teachingNorms);const bp=object(o.blueprint);for(const key of ["id","title","learningGoal","scope"])string(bp,key);array(o,"previousSummaries");}
function activity(o:Record<string,unknown>){plan(o);string(o,"runId");object(o.plan);const slot=object(o.slot);for(const key of ["slotId","goal","title"])string(slot,key);for(const key of ["requiredCoverage","requiredSections","dependsOn"])array(slot,key);array(o,"history");array(o,"evidence");object(o.remainingLoadBudget);if(o.evidenceState!=="known"&&o.evidenceState!=="unknown")throw new Error("Invalid evidenceState");}
function request(value:unknown):AIGatewayRequest {const o=object(value);string(o,"system");string(o,"user");const parsed=object(JSON.parse(o.user as string));activity(parsed);return o as unknown as AIGatewayRequest;}
/** Pure compiler. Configuration only controls prose; identity, routing and JSON layout remain code. */
function compileUnprojectedRequest(nodeId:PromptNodeId,context:unknown,snapshot:PromptSnapshot):AIGatewayRequest {
 if(Buffer.byteLength(JSON.stringify(context)??"null")>1_000_000)throw new Error("Node context too large");
 const o=object(context);const layout=snapshot.bundle.baseProfile==="accepted"?AcceptedLayout:DevelopmentLayout;
 switch(nodeId){
 case "course-contract": string(object(o.seed),"seed");return contractRequest(o as unknown as ContractGenerateInput,snapshot);
 case "learning-design": string(o,"userBrief");array(o,"references");if(o.current!==null)object(o.current);return designRequest(o as unknown as LearningDesignGenerateInput,snapshot);
 case "course-outline": string(o,"userBrief");if(o.base!==null)object(o.base);return outlineRequest(o as unknown as OutlineGenerateInput,snapshot,object(o.contract??o.approvedContract) as unknown as LearningDesignContract);
 case "version-content":object(o.blueprint);object(o.learningDesign);object(o.teachingNorms);array(o,"previousSummaries");return versionRequest(o as unknown as VersionGenerationContext,snapshot);
 case "answer-judge":string(o,"prompt");string(o,"answer");array(o,"acceptedValues");return judgeRequest(o as unknown as AnswerJudgeInput,snapshot);
 case "activity-plan":plan(o);return layout.buildPlanRequest(o as unknown as PlanContext,snapshot);
 case "activity-draft":activity(o);return layout.buildActivityRequest(o as unknown as ActivityContext,snapshot);
 case "activity-editor":{const original=request(o.originalRequest);if(!Object.hasOwn(o,"draft"))throw new Error("Editor requires draft");return snapshot.bundle.baseProfile === "development" ? DevelopmentLayout.buildActivityEditorRequest(JSON.parse(original.user),o.draft,original,o.draftDiagnostics as DraftDiagnostics|undefined,snapshot) : AcceptedLayout.buildActivityEditorRequest(JSON.parse(original.user),o.draft,original,snapshot); }
 case "activity-assessment":{const original=request(o.originalRequest);if(!Object.hasOwn(o,"edited"))throw new Error("Assessment requires edited");return layout.buildActivityAssessmentReviewRequest(original,o.edited,snapshot);}
 default:throw new Error("Unknown prompt node");
 }
}

export function compilePromptRequest(nodeId:PromptNodeId,context:unknown,snapshot:PromptSnapshot):AIGatewayRequest {
 const request=compileUnprojectedRequest(nodeId,context,snapshot);
 return snapshot.bundle.requestLayout==="compact-v1"?compactPromptRequest(nodeId,request):request;
}
