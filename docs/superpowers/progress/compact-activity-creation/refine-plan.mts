import {readFile,writeFile} from 'node:fs/promises';
import {createPromptSnapshot} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-bundle.ts';
const root='D:/proj/learning_stack/docs/superpowers/progress/compact-activity-creation';const bundle=JSON.parse(await readFile(root+'/working-bundle.json','utf8'));
bundle.texts['activity-plan.system.guidance']+='\n覆盖分配的语义边界：contract 某阶段 purpose 若同时列举多个能力，它是整个阶段的总目的，不可塞进只教其中一项的首槽。将这种广义 purpose 原文分配到范围内最后一个教学槽，让该槽结合真实前序活动总结承接整体目标；首槽只分配与其局部 goal 一致的 expectedEvidence 或补充局部子目标。requiredCoverage 的顶层集合和所有原文仍完整保留。两种需要各自示范与练习的独立能力应分别拥有教学槽，不能仅用“及”合并成一个大任务。识记很多对象的完整 expectedEvidence 不机械改写或拆词，可以在前面安排少量对象的识读铺垫，待范围内最后相关教学槽保留完整 evidence 做整体检查；此时明示哪些是已教内容的复习，哪些是当前新内容。总 learningGoal 放在最后已有教学槽，不额外新建只有综合总结而没有局部教学目标的槽。每个槽的 goal 和全部 requiredCoverage 必须可以在该槽的实际教学/检测负担内兑现。';
const style='\n依据本轮真实产物修订的通用要求：生活场景需要人物正在完成一项具体日常任务（例如整理记录、辨认标记、协作制作材料），有可说明的操作目的；不能只有人物翻书遇到术语。明确写“虚构教学场景”，让故事贯穿规则与示范，使用简短自然口语。类比只是帮助理解，不声称符号决定真实后果；不要为装饰加入未提供或未经核对的引句出处，更不能把传统表述写成已证实的现实规律。符号类型使用一种前后一致且可见区分的表示；字形与文字描述逐项相符。';
bundle.texts['activity-draft.system.guidance']+=style;
bundle.texts['activity-editor.system.guidance']+=style+'\n本次重点复核：incorrect 反馈只能提示检查位置、步骤或条件，不可给出识别标准的答案性复述、正确项、符号类型或结果。每题与正文以及全部其他题逐一比较，别题题干/格式说明不得直接写出该题正确结果；换用不同未解答组合，反馈只针对本题。保留必要能力检测，减少重复问同一术语，不为填目标题量增加同义题；明确最低题量仍须遵守。先逐项修复这些缺陷，再输出完整活动，不输出自评清单。';
const snapshot=createPromptSnapshot(bundle);await writeFile(root+'/refined-working-bundle.json',JSON.stringify(bundle,null,2));console.log(snapshot.bundleHash);
