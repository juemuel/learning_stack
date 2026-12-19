import {z} from 'zod';
import type {WorkbenchCourseOrigin,WorkbenchFlowListInput,WorkbenchFlowPage,WorkbenchPublicationsResult} from '../../shared/workbench-library-contracts.js';
import {ApiError} from './authoring-client.js';
const flowId=z.string().regex(/^flow-[a-f0-9-]{36}$/),courseId=z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const result=z.object({courseId,syllabusRevisionId:z.string(),blueprintId:z.string(),runId:z.string(),activitySnapshotId:z.string(),courseUrl:z.string().regex(/^\/learn\/courses\/[a-z0-9-]+$/)});
const publication=z.object({flowId,outputHash:z.string(),title:z.string(),createdAt:z.string(),state:z.enum(['pending','completed']),result:result.nullable(),availability:z.enum(['available','missing','unknown'])});
const statuses=['queued','running','succeeded','failed','interrupted'] as const;
const page=z.object({records:z.array(z.object({flowId,title:z.string().nullable(),startedAt:z.string().nullable(),status:z.enum([...statuses,'unavailable']),flowKind:z.enum(['adaptive-activity','compat-version']).nullable(),startNodeId:z.string().nullable(),actualAICalls:z.number().nullable(),source:z.object({courseId,title:z.string(),blueprintId:z.string()}).nullable(),publications:z.array(publication),issue:z.string().nullable()})),nextCursor:z.string().nullable()});
const publications=z.object({publications:z.array(publication),issues:z.array(z.string())});
const origin=z.object({origin:z.object({courseId,flowId,title:z.string()}).nullable()});
export interface WorkbenchLibraryClient{records(input?:WorkbenchFlowListInput,signal?:AbortSignal):Promise<WorkbenchFlowPage>;publications(flowId:string,signal?:AbortSignal):Promise<WorkbenchPublicationsResult>;origin(courseId:string,signal?:AbortSignal):Promise<{origin:WorkbenchCourseOrigin|null}>;}
async function read<T>(path:string,schema:z.ZodType,signal?:AbortSignal):Promise<T>{let response:Response;try{response=await fetch('/api/prompt-workbench'+path,{signal,headers:{Accept:'application/json'}});}catch(e){throw new ApiError(0,null,e instanceof Error?e.message:'读取失败');}const body=await response.json().catch(()=>null);if(!response.ok)throw new ApiError(response.status,body?.code??null,body?.message??`读取失败（HTTP ${response.status}）`);const parsed=schema.safeParse(body);if(!parsed.success)throw new ApiError(200,'INVALID_RESPONSE','记录服务返回的数据不完整');return parsed.data as T;}
export function createWorkbenchLibraryClient():WorkbenchLibraryClient{return {
 records:(input={},signal)=>{const q=new URLSearchParams();for(const [k,v]of Object.entries(input))if(v!==undefined&&v!=='')q.set(k,String(v));return read('/flows'+(q.size?'?'+q.toString():''),page,signal);},
 publications:async(id,signal)=>{const value=await read<WorkbenchPublicationsResult>(`/flows/${encodeURIComponent(id)}/publications`,publications,signal);if(value.publications.some(p=>p.flowId!==id))throw new ApiError(200,'INVALID_RESPONSE','发布关系身份不一致');return value;},
 origin:async(id,signal)=>{const value=await read<{origin:WorkbenchCourseOrigin|null}>(`/courses/${encodeURIComponent(id)}/origin`,origin,signal);if(value.origin&&value.origin.courseId!==id)throw new ApiError(200,'INVALID_RESPONSE','课程来源身份不一致');return value;}
};}
