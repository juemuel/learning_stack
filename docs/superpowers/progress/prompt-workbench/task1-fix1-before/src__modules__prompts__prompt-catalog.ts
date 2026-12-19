import type { PromptSnapshot } from "./prompt-bundle.js";
import { PROMPT_NODE_IDS, type PromptNodeId, type PromptNodeDescriptor, type PromptPartDescriptor, type PromptBundle, type PromptEdge } from "../../shared/prompt-contracts.js";
import { examplePromptContext } from "./prompt-examples.js";
const descriptions:Record<PromptNodeId,[string,string,string,string[],string,string]>={
 "course-contract":["课程设计推导","从用户意图推导教学契约","创建或修订课程设计",["课程意图","参考资料","现行设计及反馈"],"设计信封：intent/contract/assumptions/evidence/unresolved","确定性校验失败最多自动修正一次，同配置"],
 "learning-design":["兼容学习设计","为旧大纲接口推导学习设计","仅未提供批准契约时",["学习目标","参考资料","旧契约"],"LearningDesignContract","无自动重试"],
 "course-outline":["课程大纲","按批准教学规则安排版本路线","契约批准后；兼容入口可先推导设计",["完整用户意图","批准契约","现行大纲及反馈"],"OutlineDraft","无自动重试"],
 "version-content":["整版本内容（兼容）","一次生成整个版本的活动与题目","one-shot 路径",["版本蓝图","教学规范","历史版本摘要"],"activities/questions/summaryForNextVersion","无节点内部自动重试"],
 "activity-plan":["活动路线规划","冻结本版本活动顺序与目标分配","adaptive 新版本",["版本蓝图","批准契约","历史摘要"],"slots/requiredCoverage","无节点内部自动重试"],
 "activity-draft":["当前活动起草","按冻结目标和实际证据教当前步骤","每个完整 Activity 生成的第一阶段",["冻结计划与当前槽","已发布历史","实际答题证据","剩余负荷"],"activity/questions/coveredGoals/teachingSummary","下一阶段编辑；不增加自动外呼"],
 "activity-editor":["教学编辑","核对并必要实质改写未发布草稿","当前 Activity 的第二阶段",["原请求与冻结上下文","真实草稿","局部结构诊断（development）"],"完整同一四字段 payload","无节点内部自动重试"],
 "activity-assessment":["符号检查题复核","独立核对符号关系题且守恒正文","仅传统符号课程且目标含分类/编码/关系",["原冻结目标","编辑后完整 payload"],"同一四字段；只允许修订 questions 与摘要","条件第三次调用，守恒校验不增加调用"],
 "answer-judge":["简答语义判定（兼容）","规则判错后的允许语义补判","仅旧系统明确允许 AI 的自由简答；必做 adaptive 禁用",["题面","参考答案","实际作答","快照语言风格"],"verdict/feedback","仅格式失败重试一次，同配置"]
};
export function promptNodes(snapshot?:PromptSnapshot):PromptNodeDescriptor[]{return PROMPT_NODE_IDS.map(id=>{const [title,purpose,condition,inputSources,outputDescription,retryDescription]=descriptions[id];return {id,title,purpose,condition,inputSources,outputDescription,retryDescription,exampleContext:examplePromptContext(id,snapshot)};});}
export const PROMPT_EDGES:PromptEdge[]=[{from:"course-contract",to:"course-outline",condition:"用户批准契约后"},{from:"learning-design",to:"course-outline",condition:"旧接口缺批准契约"},{from:"course-outline",to:"version-content",condition:"兼容整版本生成"},{from:"course-outline",to:"activity-plan",condition:"自适应版本"},{from:"activity-plan",to:"activity-draft",condition:"当前冻结槽"},{from:"activity-draft",to:"activity-editor",condition:"始终第二阶段"},{from:"activity-editor",to:"activity-assessment",condition:"传统符号且相关目标"}];
export function promptParts(bundle:PromptBundle):PromptPartDescriptor[]{return Object.keys(bundle.texts).map(key=>({key,title:key,editable:!key.includes(".schema"),nodeIds:partNodes(key),variables:[...bundle.texts[key]!.matchAll(/\{\{([^{}]+)\}\}/g)].map(m=>m[1]!)}));}

function partNodes(key:string):PromptNodeId[]{
 if(key.startsWith("shared.payload."))return ["version-content","activity-draft","activity-editor"];
 if(key.startsWith("shared.reference-"))return ["course-contract","learning-design","course-outline"];
 if(key.startsWith("shared.contract-retry"))return ["course-contract"];
 if(key.startsWith("shared.default-language"))return ["answer-judge"];
 if(key.startsWith("shared.teaching-style"))return ["activity-draft","activity-editor","activity-assessment"];
 if(key.startsWith("shared.final-checklist")||key.startsWith("shared.symbolic-"))return ["activity-draft","activity-editor"];
 if(key.startsWith("shared.evidence"))return ["activity-draft"];
 return PROMPT_NODE_IDS.filter(id=>key.startsWith(id+"."));
}
