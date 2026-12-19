import type { PromptBundle, PromptNodeId } from "./prompt-contracts.js";
import type { ContentSource } from "./adaptive-contracts.js";
import type {AIStreamProgress} from './ai-stream-progress.js';
export type FlowKind="adaptive-activity"|"compat-version";
export type FlowStatus="queued"|"running"|"succeeded"|"failed"|"interrupted";
export type StepStatus="pending"|"running"|"succeeded"|"failed"|"skipped"|"seeded";
export type FlowSelector={kind:"index";value:number}|{kind:"id";value:string};
export type TransferTemplateId="outline-input-transfer"|"version-select"|"plan-context-transfer"|"slot-select"|"activity-context-transfer";
export type FlowMapTarget="userBrief"|"references"|"previousSummaries"|"history";
export type FlowMapSource="flow.seed"|"flow.contract"|"flow.seedHistory"|"empty-reference-set"|"empty-summaries"|"empty-history";
export type SafeOp={op:"map-field";target:FlowMapTarget;source:FlowMapSource;pointer:string}|{op:"select-version"|"select-slot";selector:FlowSelector};
export interface FlowTransferBundle {schemaVersion:1;steps:Record<TransferTemplateId,{label:string;safeOps:SafeOp[]}>;}
export interface FlowTransferRevision {revisionId:string;transferHash:string;bundle:FlowTransferBundle;}
export interface FlowTransferHistory {revisionId:string;transferHash:string;createdAt:string|null;builtin:boolean;}
export interface FlowSeedHistory {previousSummaries:string[];history:Array<{source:ContentSource;summary:string;coveredGoals:string[]}>;}
export interface FlowStartInput {sourceRef?:string;clientRequestId:string;flowKind:FlowKind;startNodeId:PromptNodeId;promptBundle:PromptBundle;transferBundle:FlowTransferBundle;contextSource:"example"|"custom";startContext?:unknown;seedHistory?:FlowSeedHistory;continuationMode:"first-slot-only"|"independent-seed";}
export type FlowPreviewInput=Omit<FlowStartInput,"clientRequestId">;
export interface FlowStepTemplate {templateStepId:string;kind:"ai"|"process"|"condition"|"gate";nodeId:PromptNodeId|null;operationId:string|null;label:string;readonly:boolean;inputDescription:string;outputDescription:string;}
export interface FlowEdgeTemplate {edgeId:string;fromTemplateStepId:string;toTemplateStepId:string;}
export interface FlowSelected {requested:FlowSelector;id:string|null;index:number|null;total:number|null;source:"generated"|"example-seed"|"custom-seed";}
export interface FlowSelections {version:FlowSelected;slot:FlowSelected;continuationMode:FlowStartInput["continuationMode"];}
export interface FlowProcessingResult {templateStepId:TransferTemplateId;status:"computed"|"deferred";input:unknown;output:unknown;inputHash:string;outputHash:string|null;changes:Array<{target:string;source:string;pointer:string;value:unknown;valueHash:string}>;requiredSources:string[];warnings:string[];}
export interface FlowPreview {flowKind:FlowKind;startNodeId:PromptNodeId;promptHash:string;transferHash:string;contextSource:"example"|"custom";steps:FlowStepTemplate[];edges:FlowEdgeTemplate[];maxAICalls:number;minAICalls:number;versionCount:number|null;slotCount:number|null;selections:FlowSelections;startContext:unknown;processedSeed:unknown;warnings:string[];}
export interface FlowStepRecord {streamProgress?:AIStreamProgress;stepId:string;templateStepId:string;kind:FlowStepTemplate["kind"];nodeId:PromptNodeId|null;operationId:string|null;status:StepStatus;reason:string|null;startedAt:string|null;finishedAt:string|null;durationMilliseconds:number|null;callStarted:string|null;inputHash:string|null;outputHash:string|null;requestHash:string|null;responseHash:string|null;artifactAvailable:boolean;issues:string[];}
export interface FlowTransition {eventId:string;seq:number;edgeId:string;fromStepId:string;toStepId:string;status:"entered"|"completed"|"skipped";at:string;reason:string|null;}
export interface FlowValidation {scope:"single-activity"|"one-version";structural:"passed"|"failed"|"not-run";deterministic:"passed"|"failed"|"not-run";semantic:"not-run";issues:string[];gateVersion:string|null;checkedAt:string|null;}
export interface FlowRun {flowId:string;flowKind:FlowKind;startNodeId:PromptNodeId;status:FlowStatus;promptHash:string;transferHash:string;executionHash:string;model:string|null;activeStepId:string|null;activeEdgeId:string|null;revision:number;maxAICalls:number;actualAICalls:number;steps:FlowStepRecord[];transitions:FlowTransition[];contextSource:"example"|"custom";selections:FlowSelections;startedAt:string|null;finishedAt:string|null;durationMilliseconds:number|null;validation:FlowValidation;error:{code:string;stepId:string|null;message:string}|null;}
export interface FlowStepDetail {streamProgress?:AIStreamProgress;flowId:string;stepId:string;record:FlowStepRecord;input:unknown;output:unknown;request:{system:string;user:string;providerThinking?:boolean}|null;raw:string|null;callStarted:string|null;inputHash:string;outputHash:string|null;requestHash:string|null;responseHash:string|null;normalization:unknown[];gate:unknown|null;}
export interface FlowAllowlist {templateStepId:TransferTemplateId;target:FlowMapTarget|null;op:SafeOp["op"];sources:Array<{source:FlowMapSource;pointer:string;type:"string"|"references"|"summaries"|"history"}>;}
export interface FlowWorkspace {registry:Record<FlowKind,{steps:FlowStepTemplate[];edges:FlowEdgeTemplate[]}>;allowedStarts:Record<FlowKind,PromptNodeId[]>;defaults:FlowTransferRevision;active:FlowTransferRevision;draft:FlowTransferRevision|null;history:FlowTransferHistory[];safeOps:FlowAllowlist[];provider:{configured:boolean;model:string|null};workflowVersion:string;}
export interface FlowSaveDraftInput {expectedDraftRevisionId:string|null;bundle:FlowTransferBundle;}
export interface FlowActivateInput {expectedDraftRevisionId:string;expectedActiveRevisionId:string;}
export interface FlowRestoreInput {expectedDraftRevisionId:string|null;revisionId:string;}
export interface FlowProcessingPreviewInput {transferBundle:FlowTransferBundle;templateStepId:TransferTemplateId;inputSource:"example"|"custom";input?:unknown;}
