import type {PromptBundle} from '../../shared/prompt-contracts.js';

const opening='[progressive-checkpoints-v1]';
const closing='[/progressive-checkpoints-v1]';
const constraints='明确教学契约、允许题型和负荷上限优先于默认题量。question-count 是整版本累计负载，使用 remainingLoadBudget，不当作每 Activity 配额，不擅自扩容。题型为空时不得出题，剩余预算不足时减少题量；复习/反思活动可有合理例外，在已有 teachingSummary 中简短说明。不要修改 loadBudget 或冻结契约，不增加 AI 调用。关键掌握检查采用可判定题，自评不能替代 required 的规则判定题。';
const creation='普通新教学 Activity 默认生成 3–4 道渐进检查题，覆盖实际讲授的知识点，按识别/理解 → 应用/区分 → 新情境迁移排列。单知识点使用不同情境和难度，不换词重复。题干生活化、简短直接，不堆定义和形式化叙述；题目条件自足，不提前公布答案。起草与教学编辑负责在契约允许时形成题组并同步题目绑定及其引用。';
const assessment='只能校核既有题的知识覆盖、递进和正确性；保持题目数量、ID、顺序和绑定不变，不得新增、删除或重排题目。普通新教学 Activity 的 3–4 道渐进检查题由起草/教学编辑形成，复核不得为了默认题量补题。检查既有题的识别/理解 → 应用/区分 → 新情境迁移是否自然，题干生活化；发现递进缺口只在既有题及允许字段内修正。';

/** Pure, explicit migration of editable guidance; never applied during request compilation. */
export function withProgressiveCheckpointGuidance(bundle:PromptBundle):PromptBundle {
 const texts={...bundle.texts};
 for(const node of ['activity-draft','activity-editor','activity-assessment']){
  const key=node==='activity-assessment'?'activity-assessment.system.01.guidance':node+'.system.guidance',original=texts[key];
  if(typeof original!=='string')throw new Error('Missing editable guidance: '+key);
  const nodeConstraints=node==='activity-assessment'?constraints.replace('题型为空时不得出题，剩余预算不足时减少题量','题型为空或剩余预算不足时，仅指出既有题的契约冲突，不增删题；交回起草/教学编辑处理'):constraints;
  const block=opening+'\n'+(node==='activity-assessment'?assessment:creation)+'\n'+nodeConstraints+'\n'+closing;
  const start=original.indexOf(opening),end=start<0?-1:original.indexOf(closing,start);
  if(start>=0&&end<0)throw new Error('Incomplete progressive checkpoint guidance');
  texts[key]=start<0?original+'\n'+block:original.slice(0,start)+block+original.slice(end+closing.length);
 }
 return {...bundle,texts};
}
