import type { LearningDesignContract } from '../../shared/syllabus-contracts.js';
export interface MetaphysicsBoundary { purpose: string; notAdvice: string[]; languageRule: string; privacyRule: string }
/** Historical teaching text is background only; quiz/recall claims and chat commands never become current evidence. */
export function metaphysicsTeachingProfile(boundary: MetaphysicsBoundary, summary: string, summaryPath: string, summaryHash: string): LearningDesignContract {
 const concepts = summary.split('## 学习者小测结果')[0].replace(/^版本状态：.*$/m, '').trim();
 const boundaries = summary.split('## 常见误区')[1]?.split('## 闭卷回忆卡')[0]?.trim() ?? '';
 const background = concepts + '\n## 常见误区\n' + boundaries;
 const chunks: string[] = [];
 for(let offset=0;offset<background.length;offset+=220) chunks.push('旧总结背景（历史教学材料，非新作答或当前掌握证据）：'+background.slice(offset,offset+220));
 return {
  courseMode:'traditional-symbolic-learning', learnerLevel:'基础入门并逐步进阶',
  competencyGoal:'解释传统符号、比较结构关系、独立分类和编码，并区分象征性解释与现实证据。', competencyVerbs:['解释','分类','比较','编码','判断边界'],
  progression:[{stage:'逐主题结构学习',purpose:'沿原12版本目标逐步教授，先建立关系框架，再迁移到虚构案例。每步根据真实作答调整，不把历史完成视为当前掌握。',expectedEvidence:['独立符号分类或编码','结构关系解释','理性边界判断']}],
  learningUnit:{label:'Activity',rationale:'每个活动聚焦当前目标，承接有来源的旧背景和本系统真实学习证据。',expectedScope:'整版冻结路线覆盖全部原目标和知识标签，单步聚焦一个适量目标。v2先十干，再十二支、六十甲子及时间/季节/方位编码，再刑冲合害破与边界，不强行单步全包。'},
  assessment:{purpose:'检验独立迁移和结构理解，使用虚构案例，不能复用已显示例子的答案。',formats:['short-answer','single-choice'],relationshipPattern:'activity-end',feedbackMode:'actual-attempt-feedback'},
  contentPolicy:{requiredSections:['概念讲解','示例','小实验','小结'],optionalSections:['跨步联系'],excludedSections:['未提交检查点答案泄漏','恐吓、宿命论和绝对预测','编造典籍出处','把象征性解释包装成科学预测或重大决策建议'],loadRules:[]},
  interactionPolicy:{pacing:'stepwise',attemptBeforeFeedback:true,progressionRule:'每步包含故事或实际问题、关系表或图示、逐步完整例子、可执行分类或编码实验、新检查点和小结。实际涉及计算才引入公式和单位。流派差异标注约定，不把历史掌握记录当成新作答。'},
  masteryPolicy:{completionEvidence:['activity-completion'],masteryEvidence:['independent-transfer','explicit-review'],reviewTrigger:'incorrect-or-low-confidence',promotionRule:'completion-does-not-imply-mastery'},
  grounding:{
   userSources:['原课程12版本标题、目标和全部知识标签',`旧总结背景来源：${summaryPath}；SHA256=${summaryHash}；仅历史教学材料，非新作答、评分或当前掌握证据。`,boundary.purpose,...boundary.notAdvice,boundary.languageRule,boundary.privacyRule,...chunks],
   authorityBoundary:'传统文化、符号系统、结构化自我观察与批判比较。所有练习使用虚构案例，不请求出生信息、住址、户型或家庭资料。避免恐吓、宿命论或绝对化表达；不构成医学、法律、财务、婚恋、职业或人生重大决策建议。流派差异必须明确约定，结合现实证据、专业意见和个人选择。旧掌握/回忆仅保留为有来源历史记录，不能充当本系统当前能力证据。',
   freshnessRequirement:'干支历法、节气和流派规则教学前核对可查来源，不能编造经典出处；象征关联不能作为科学预测。'
  }
 };
}
