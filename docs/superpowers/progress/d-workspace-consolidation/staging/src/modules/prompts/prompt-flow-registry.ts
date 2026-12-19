import type { FlowKind,FlowStepTemplate,FlowEdgeTemplate,FlowAllowlist } from "../../shared/prompt-flow-contracts.js";
import type { PromptNodeId } from "../../shared/prompt-contracts.js";
export const FLOW_WORKFLOW_VERSION="prompt-flow-v1";
export const FLOW_ALLOWED_STARTS:Record<FlowKind,PromptNodeId[]>={"adaptive-activity":["course-contract","course-outline","activity-plan","activity-draft","activity-editor","activity-assessment"],"compat-version":["learning-design","course-outline","version-content"]};
const ai=(nodeId:PromptNodeId):FlowStepTemplate=>({templateStepId:"ai:"+nodeId,kind:"ai",nodeId,operationId:null,label:nodeId,readonly:true,inputDescription:"冻结生产上下文与同一 compiler 的 request",outputDescription:"provider 原始原文"});
const process=(operationId:string,kind:FlowStepTemplate["kind"]="process"):FlowStepTemplate=>({templateStepId:operationId,kind,nodeId:null,operationId,label:operationId,readonly:!["outline-input-transfer","version-select","plan-context-transfer","slot-select","activity-context-transfer"].includes(operationId),inputDescription:"此次执行真实上游或显式起点 seed",outputDescription:"正式纯 helper / typed transfer 实际结果"});
const node=(id:PromptNodeId)=>[ai(id),process("decode:"+id)];
const adaptive=[...node("course-contract"),process("contract-materialize-and-gate","gate"),process("outline-input-transfer"),...node("course-outline"),process("outline-check","gate"),process("version-select"),process("plan-context-transfer"),...node("activity-plan"),process("plan-gate","gate"),process("slot-select"),process("activity-context-transfer"),...node("activity-draft"),process("draft-diagnostics"),...node("activity-editor"),process("assessment-condition","condition"),...node("activity-assessment"),process("assessment-conservation","gate"),process("activity-normalize"),process("activity-final-gate","gate")];
const compat=[...node("learning-design"),process("learning-design-materialize"),process("outline-input-transfer"),...node("course-outline"),process("outline-check","gate"),process("version-select"),process("plan-context-transfer"),...node("version-content"),process("compat-payload-and-gate","gate")];
function registry(steps:FlowStepTemplate[]):{steps:FlowStepTemplate[];edges:FlowEdgeTemplate[]}{return {steps,edges:steps.slice(1).map((s,i)=>({edgeId:steps[i]!.templateStepId+"->"+s.templateStepId,fromTemplateStepId:steps[i]!.templateStepId,toTemplateStepId:s.templateStepId}))};}
export const FLOW_REGISTRY:Record<FlowKind,ReturnType<typeof registry>>={"adaptive-activity":registry(adaptive),"compat-version":registry(compat)};
export const FLOW_SAFE_OPS:FlowAllowlist[]=[
 {templateStepId:"outline-input-transfer",target:"userBrief",op:"map-field",sources:[{source:"flow.seed",pointer:"/userBrief",type:"string"},{source:"flow.contract",pointer:"/competencyGoal",type:"string"}]},
 {templateStepId:"outline-input-transfer",target:"references",op:"map-field",sources:[{source:"flow.seed",pointer:"/references",type:"references"},{source:"empty-reference-set",pointer:"",type:"references"}]},
 {templateStepId:"version-select",target:null,op:"select-version",sources:[]},
 {templateStepId:"plan-context-transfer",target:"previousSummaries",op:"map-field",sources:[{source:"flow.seedHistory",pointer:"/previousSummaries",type:"summaries"},{source:"empty-summaries",pointer:"",type:"summaries"}]},
 {templateStepId:"slot-select",target:null,op:"select-slot",sources:[]},
 {templateStepId:"activity-context-transfer",target:"history",op:"map-field",sources:[{source:"flow.seedHistory",pointer:"/history",type:"history"},{source:"empty-history",pointer:"",type:"history"}]}
];
