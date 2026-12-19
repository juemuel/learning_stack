import type { PromptNodeId } from "../../shared/prompt-contracts.js";
import { compilePromptRequest } from "./prompt-compiler.js";
import { createPromptSnapshot, ACCEPTED_PROMPTS, type PromptSnapshot } from "./prompt-bundle.js";
const learningDesign={courseMode:"quantitative",learnerLevel:"入门",competencyGoal:"能计算复利终值并解释变化",competencyVerbs:["计算","解释"],progression:[{stage:"基础",purpose:"计算复利终值",expectedEvidence:["在新参数中独立计算终值"]},{stage:"理解",purpose:"解释利息继续计息",expectedEvidence:["解释复利增长原因"]}],learningUnit:{label:"Activity",rationale:"一个能力一个活动",expectedScope:"计算与解释"},assessment:{purpose:"独立迁移",formats:["single-choice"],relationshipPattern:"activity-end",feedbackMode:"rule"},contentPolicy:{requiredSections:["讲解","例子","小结"],optionalSections:[],excludedSections:[],loadRules:[]},interactionPolicy:{pacing:"stepwise",attemptBeforeFeedback:true,progressionRule:"完成当前活动再继续"},masteryPolicy:{completionEvidence:["activity-completion"],masteryEvidence:["new-case-application"],reviewTrigger:"incorrect",promotionRule:"completion-does-not-imply-mastery"},grounding:{userSources:[],authorityBoundary:"仅给定教学条件，不构成投资建议",freshnessRequirement:"不涉及实时市场信息"}};
const teachingNorms={languageStyle:"简体中文，像老师面对面讲解",learningDesign,interactionRules:["先独立作答"],requiredContentSections:["讲解","例子","小结"]};
const blueprint={id:"v1",title:"复利入门",introduction:"为学习者说明复利",learningGoal:"计算复利终值并解释变化",scope:"一个计算活动",estimatedStudyTime:"30分钟",boundaries:{professional:["不构成投资建议"],safety:[],copyright:[]}};
const identity={courseId:"demo-course",syllabusRevisionId:"demo-syllabus",blueprintId:"v1",learnerId:"default"};
const slot={slotId:"demo-slot",order:0,title:"复利计算",goal:blueprint.learningGoal,dependsOn:[],requiredCoverage:[blueprint.learningGoal],requiredSections:["讲解","例子","小结"]};
const base={identity,contractRevisionId:"demo-contract",learningDesign,teachingNorms,blueprint,previousSummaries:[]};
const activityContext={...base,runId:"demo-run",slot,plan:{planId:"demo-plan",identity,slots:[slot],requiredCoverage:slot.requiredCoverage,inputHash:"0".repeat(64),generatedAt:"2026-10-09T00:00:00.000Z"},history:[],evidence:[],evidenceState:"unknown",remainingLoadBudget:{}};
const draft={activity:{id:slot.slotId,title:slot.title,kind:"reading",purpose:slot.goal,contentBlocks:[{type:"prose",blockId:"demo-slot-body",paragraphs:["这是供单节点预览的示例草稿，不是已生成或已验收教材。"]}],questionBindings:[],completionRule:{type:"content-read"}},questions:[],coveredGoals:slot.requiredCoverage,teachingSummary:"单节点示例，无学习证据。"};
export function examplePromptContext(nodeId:PromptNodeId, snapshot:PromptSnapshot=createPromptSnapshot(ACCEPTED_PROMPTS)):unknown {
 switch(nodeId){
 case "course-contract":return {courseId:"demo-course",draftRevision:0,seed:{seed:"建立循序渐进的复利入门课程",references:[{label:"用户示例资料",content:"仅给定教学条件；先解释再独立练习。"}]}};
 case "learning-design":return {userBrief:"建立复利入门课程",references:[],current:null};
 case "course-outline":return {userBrief:"建立复利入门课程",base:null,approvedContract:structuredClone(learningDesign)};
 case "version-content":return structuredClone({...base});
 case "activity-plan":return structuredClone(base);
 case "activity-draft":return structuredClone(activityContext);
 case "activity-editor":return {originalRequest:compilePromptRequest("activity-draft",structuredClone(activityContext),snapshot),draft:structuredClone(draft)};
 case "activity-assessment":return {originalRequest:compilePromptRequest("activity-draft",structuredClone(activityContext),snapshot),edited:structuredClone(draft)};
 case "answer-judge":return {prompt:"为什么复利增长中后期利息会增加？",acceptedValues:["利息加入本金后继续计息"],answer:"之前的利息也继续产生利息",languageStyle:"简体中文"};
 }
}
