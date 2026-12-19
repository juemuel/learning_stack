import type {FlowKind,FlowStatus} from './prompt-flow-contracts.js';
import type {PromptNodeId} from './prompt-contracts.js';
import type {WorkbenchPublishResult} from './workbench-candidate-contracts.js';

export interface WorkbenchPublication {
 flowId:string;outputHash:string;title:string;createdAt:string;
 state:'pending'|'completed';result:WorkbenchPublishResult|null;
 availability:'available'|'missing'|'unknown';
}
export interface WorkbenchFlowSummary {
 flowId:string;title:string|null;startedAt:string|null;status:FlowStatus|'unavailable';
 flowKind:FlowKind|null;startNodeId:PromptNodeId|null;actualAICalls:number|null;
 source:{courseId:string;title:string;blueprintId:string}|null;
 publications:WorkbenchPublication[];issue:string|null;
 archived?:boolean|null;archivedAt?:string|null;
}
export interface WorkbenchFlowPage {records:WorkbenchFlowSummary[];nextCursor:string|null;}
export interface WorkbenchPublicationsResult {publications:WorkbenchPublication[];issues:string[];}
export interface WorkbenchFlowListInput {limit?:number;cursor?:string;query?:string;status?:FlowStatus;archive?:'active'|'archived'|'all';}
export interface WorkbenchArchiveResult {flowId:string;archived:boolean;archivedAt:string|null;}
export interface WorkbenchCourseOrigin {courseId:string;flowId:string;title:string;}
