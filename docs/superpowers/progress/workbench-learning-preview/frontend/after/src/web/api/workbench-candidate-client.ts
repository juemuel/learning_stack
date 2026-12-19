import {z} from 'zod';
import {activitySchema,questionSchema} from '../../shared/version-contracts.js';
import type {FrozenWorkbenchSource,WorkbenchCandidate,WorkbenchCourseSource,WorkbenchFreezeInput,WorkbenchPublishInput,WorkbenchPublishResult} from '../../shared/workbench-candidate-contracts.js';
import {ApiError} from './authoring-client.js';
const object=z.record(z.string(),z.unknown());
const sourceInfo=z.object({courseId:z.string(),title:z.string(),syllabusRevisionId:z.string(),contractRevisionId:z.string(),blueprintId:z.string(),excludedVersionIds:z.array(z.string())});
const course=z.object({contractDraft:z.object({contract:z.object({competencyGoal:z.string()}).passthrough()}).passthrough(),outline:z.object({title:z.string(),description:z.string(),versionBlueprints:z.array(z.object({id:z.string(),title:z.string(),learningGoal:z.string()}).passthrough())}).passthrough(),userBrief:z.string(),references:z.array(object)}).passthrough();
const plan=z.object({slots:z.array(z.object({slotId:z.string(),title:z.string()}).passthrough())}).passthrough();
const provenance=z.object({finalStepId:z.string(),promptHash:z.string(),transferHash:z.string(),executionHash:z.string(),steps:z.array(z.object({stepId:z.string(),templateStepId:z.string(),inputHash:z.string().nullable(),outputHash:z.string().nullable(),requestHash:z.string().nullable(),responseHash:z.string().nullable()}))});
const candidate=z.object({provenance,flowId:z.string(),outputHash:z.string(),activityPayload:z.object({activity:activitySchema,questions:z.array(questionSchema),coveredGoals:z.array(z.string()),teachingSummary:z.string()}),context:z.object({blueprint:z.object({id:z.string(),title:z.string()}).passthrough()}).passthrough(),plan,source:sourceInfo.nullable(),course:course.nullable(),validation:z.object({structural:z.enum(['passed','failed','not-run']),deterministic:z.enum(['passed','failed','not-run']),semantic:z.literal('not-run')}).passthrough(),publication:z.object({eligible:z.boolean(),reasons:z.array(z.string())})});
const sources=z.object({courses:z.array(z.object({courseId:z.string(),title:z.string(),available:z.boolean(),reason:z.string().nullable(),versions:z.array(z.object({blueprintId:z.string(),title:z.string()}))}))});
const frozen=z.object({sourceRef:z.string(),source:sourceInfo,startContext:object,derivedOutline:object,course,brief:z.string()});
const published=z.object({courseId:z.string(),syllabusRevisionId:z.string(),blueprintId:z.string(),runId:z.string(),activitySnapshotId:z.string(),courseUrl:z.string().regex(/^\/learn\/courses\/[a-z0-9-]+$/)});
export interface WorkbenchCandidateClient {
 sources(signal?:AbortSignal):Promise<WorkbenchCourseSource[]>;
 freeze(input:WorkbenchFreezeInput,signal?:AbortSignal):Promise<FrozenWorkbenchSource>;
 candidate(flowId:string,signal?:AbortSignal):Promise<WorkbenchCandidate>;
 publish(flowId:string,input:WorkbenchPublishInput):Promise<WorkbenchPublishResult>;
}
async function request<T>(path:string,schema:z.ZodType,method='GET',input?:unknown,signal?:AbortSignal):Promise<T>{
 let response:Response;try{response=await fetch('/api/prompt-workbench'+path,{method,signal,headers:{Accept:'application/json',...(input!==undefined?{'Content-Type':'application/json'}:{})},...(input!==undefined?{body:JSON.stringify(input)}:{})});}catch(e){throw new ApiError(0,null,e instanceof Error?e.message:'网络请求失败');}
 const body=await response.json().catch(()=>null);if(!response.ok)throw new ApiError(response.status,typeof body?.code==='string'?body.code:null,typeof body?.message==='string'?body.message:`请求失败（HTTP ${response.status}）`);
 const parsed=schema.safeParse(body);if(!parsed.success)throw new ApiError(200,'INVALID_RESPONSE','候选服务返回的数据不完整，请重新读取。');return parsed.data as T;
}
export function createWorkbenchCandidateClient():WorkbenchCandidateClient{return {
 sources:async signal=>(await request<{courses:WorkbenchCourseSource[]}>('/course-sources',sources,'GET',undefined,signal)).courses,
 freeze:async(input,signal)=>{const value=await request<FrozenWorkbenchSource>('/course-sources/freeze',frozen,'POST',input,signal);if(value.source.courseId!==input.courseId||value.source.blueprintId!==input.blueprintId)throw new ApiError(200,'INVALID_RESPONSE','冻结课程来源身份不一致');return value;},
 candidate:async(id,signal)=>{const value=await request<WorkbenchCandidate>(`/flows/${encodeURIComponent(id)}/candidate`,candidate,'GET',undefined,signal);if(value.flowId!==id)throw new ApiError(200,'INVALID_RESPONSE','候选流程身份不一致');return value;},
 publish:(id,input)=>request(`/flows/${encodeURIComponent(id)}/candidate/publish`,published,'POST',input)
};}
