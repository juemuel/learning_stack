import type {PromptBundle} from '../../shared/prompt-contracts.js';

const opening='[progressive-checkpoints-v1]';
const closing='[/progressive-checkpoints-v1]';
const constraints='明确教学契约、允许题型和负荷上限优先于默认题量。question-count 是整版本累计负载，使用 remainingLoadBudget，不当作每 Activity 配额，不擅自扩容。题型为空时不得出题，剩余预算不足时减少题量；复习/反思活动可有合理例外，在已有 teachingSummary 中简短说明。不要修改 loadBudget 或冻结契约，不增加 AI 调用。关键掌握检查采用可判定题，自评不能替代 required 的规则判定题。';
const creation='普通新教学 Activity 默认生成 3–4 道渐进检查题，覆盖实际讲授的知识点，按识别/理解 → 应用/区分 → 新情境迁移排列。单知识点使用不同情境和难度，不换词重复。题干生活化、简短直接，不堆定义和形式化叙述；题目条件自足，不提前公布答案。起草与教学编辑负责在契约允许时形成题组并同步题目绑定及其引用。';
const assessment='只能校核既有题的知识覆盖、递进和正确性；保持题目数量、ID、顺序和绑定不变，不得新增、删除或重排题目。普通新教学 Activity 的 3–4 道渐进检查题由起草/教学编辑形成，复核不得为了默认题量补题。检查既有题的识别/理解 → 应用/区分 → 新情境迁移是否自然，题干生活化；发现递进缺口只在既有题及允许字段内修正。';
const scoring='题型必须与判分方式匹配：在契约允许的题型内，识别、应用和解释判断优先使用具体生活场景的 single-choice 或 multiple-choice。规则判定 short-answer 只用于客观短值、标签或固定序列；题面只要求该确定结果，不能同时要求开放解释。开放解释不能由规则精确匹配可靠评分；需要解释的题不得只把关键词填进 accepted.values，也不得靠填充答案字数绕过检查。教学编辑和题目复核逐项核对全部 accepted.values 是否完整、正确且与题面要求一致，不保留与题意不符的裸关键词或模板化理由。严格遵守允许题型，不新增 AI 评分；required short-answer 保持 aiEnhanceFeedback:false。';
const scene='遵从原始请求中本次创作明确要求的生活场景，在冻结 slot/contract 的目标、范围和边界内，让正文、例子、实验与检查题持续围绕该场景展开；不要以泛化或无关场景替换本次明确要求。';
const transfer='在契约允许的普通教学题组中，最后一道检查题必须在未演示的新生活情境中实际应用已教规则，不能用定义复述、换词识别或抽象释义替代新情境迁移。保持与本次要求生活场景一致，在具体对象、条件或选择后果上变化；正文不得提前给出该检查题的答案。';
const judgment='每个分类或编码判断先明确观察主体、系统边界与唯一比较维度，必要前提在正文和题干中给足；讲解、题干、选项、答案、反馈和 teachingSummary 使用同一维度，不暗中改换主体、边界或判断标准。复合动作先拆分可观察部分，或明示本题只比较哪一部分；不能假设未明示的移动、位置或状态变化。用题内未排除的合理解释反查每个选项和全部 accepted.values：若相反答案也能成立，先补足主体、边界、维度与前提，再核验唯一正确性。类比不能作为普遍事实或因果证明，不能仅从删去一步或改变顺序推出必然相互依存；明确类比成立范围、差异及实际观察能够支持和不能推出的结论，正文和 teachingSummary 不把限定类比提升为普遍事实。教学编辑核对正文与总结，题目复核只在既有题及允许字段内修正。';
const exactFormats='多结果规则精确匹配短答必须在题面明确结果数量、顺序与无歧义分隔格式；在现有 normalize 和 accepted.values 内接受常见等价写法，包括符合题意的中文逗号、英文逗号及其间隔空格、顿号或空格分隔的等价序列。trim 只移除首尾空白，不会统一分隔符或内部空格；逐项核对实际题干约定、normalization 和全部 accepted.values，不能把语义正确的常见写法误判。无法可靠覆盖常见等价写法时，起草/编辑优先使用契约允许的选择题；题目复核只在既有题及允许字段内修正题面格式与合法答案，不新增手写评分层或 AI 评分，不放开允许题型。';
const numericAnswers='单结果数字精确短答也必须明确单位、数位、舍入规则及输入格式，例如明确要求整数、指定小数位或是否输入单位；这些约定与实际运算和合法答案一致，不能以隐藏的答案字符串规定精度或末尾零。trim 不负责数值等价；在现有 normalize 和 accepted.values 中允许符合题面约定的常见数值等价表示，包括不改变数值的末尾零表示。无法在现有允许格式和 accepted.values 内可靠覆盖时，起草/编辑优先使用契约允许的选择题；题目复核只在既有题允许字段内核对和修正题面与全部答案，不增加手写评分层、AI 评分或输出字段。';
const experimentConditions='变量实验的每个比较分支分别列明固定量、变化量、结果量与适用前提；切换比较分支时重新说明控制条件，不能把某一分支的固定量声称为全流程不变。独立复算每个分支的实际公式、数值与新增结论，按该分支真正固定和变化的量核对比较、正文、反馈、小结与 teachingSummary，不把正向与逆向计算的不同固定量混为一个全局声明。区分本课假设、示例适用范围与数学关系真正成立的必要条件；不能把充分范围误写成必要条件，未经论证不能使用“仅在……才成立”等排他断言。依据当前实际公式核验条件与反例，使充分/必要界限与全部实际公式一致；教学范围限制表述为本课示例采用的假设，不为扩大范围引入冻结目标之外的内容。教学编辑核对正文和总结，题目复核仍只在既有题及允许字段内修正。';

const factConsistency='涉及器具或软件操作时，明确输入符号约定、初始状态、清除或重设残留参数，以及影响结果的模式、单位与频率设置；每一步输入与输出都要能由所述状态复现。独立按实际算法复算，包括符号和单位，使计算结果、显示结果及其解释一致；不能把符号不同的显示值不加说明地当作公式结果。未核实精确按键或设备行为时，可给出可逐步验证的普通算术计算器操作，不得声称特定型号按该步骤必得某结果。正文、操作示例、实验、题目、反馈和 teachingSummary 的事实与计算保持一致。不得将示例适用范围暗示为边界之外规律必不同或可能不同；边界外的结论须由实际公式、已核实事实或反例支持，否则只说明本次未演示的范围，不添加无依据的变化猜测。教学编辑核对正文和总结，题目复核仍只在既有题及允许字段内修正，不改变活动正文、题目数量、ID、顺序和绑定。';

/** Pure, explicit migration of editable guidance; never applied during request compilation. */
export function withProgressiveCheckpointGuidance(bundle:PromptBundle):PromptBundle {
 const texts={...bundle.texts};
 for(const node of ['activity-draft','activity-editor','activity-assessment']){
  const key=node==='activity-assessment'?'activity-assessment.system.01.guidance':node+'.system.guidance',original=texts[key];
  if(typeof original!=='string')throw new Error('Missing editable guidance: '+key);
  const nodeConstraints=node==='activity-assessment'?constraints.replace('题型为空时不得出题，剩余预算不足时减少题量','题型为空或剩余预算不足时，仅指出既有题的契约冲突，不增删题；交回起草/教学编辑处理'):constraints;
  const nodeScene=node==='activity-assessment'?'核对既有题是否遵从冻结要求及已编辑内容体现的本次创作明确要求的生活场景，以及末题是否在未演示的新生活情境中实际应用已教规则；不能用定义复述、换词识别或抽象释义替代新情境迁移。只在既有题及允许字段内修正；保持活动正文、题目数量、ID、顺序和绑定不变。':scene+'\n'+transfer;
  const block=opening+'\n'+(node==='activity-assessment'?assessment:creation)+'\n'+scoring+'\n'+judgment+'\n'+exactFormats+'\n'+numericAnswers+'\n'+experimentConditions+'\n'+factConsistency+'\n'+nodeScene+'\n'+nodeConstraints+'\n'+closing;
  const start=original.indexOf(opening),end=start<0?-1:original.indexOf(closing,start);
  if(start>=0&&end<0)throw new Error('Incomplete progressive checkpoint guidance');
  texts[key]=start<0?original+'\n'+block:original.slice(0,start)+block+original.slice(end+closing.length);
 }
 return {...bundle,texts};
}
