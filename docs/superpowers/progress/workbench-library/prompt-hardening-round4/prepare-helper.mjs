import {readFile,writeFile} from 'node:fs/promises';
const file='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/prompt-hardening-round4/staged/src/modules/prompts/activity-checkpoint-guidance.ts';
let text=await readFile(file,'utf8');
const instruction="const factConsistency='涉及器具或软件操作时，明确输入符号约定、初始状态、清除或重设残留参数，以及影响结果的模式、单位与频率设置；每一步输入与输出都要能由所述状态复现。独立按实际算法复算，包括符号和单位，使计算结果、显示结果及其解释一致；不能把符号不同的显示值不加说明地当作公式结果。未核实精确按键或设备行为时，可给出可逐步验证的普通算术计算器操作，不得声称特定型号按该步骤必得某结果。正文、操作示例、实验、题目、反馈和 teachingSummary 的事实与计算保持一致。不得将示例适用范围暗示为边界之外规律必不同或可能不同；边界外的结论须由实际公式、已核实事实或反例支持，否则只说明本次未演示的范围，不添加无依据的变化猜测。教学编辑核对正文和总结，题目复核仍只在既有题及允许字段内修正，不改变活动正文、题目数量、ID、顺序和绑定。';\n";
const anchor='\n/** Pure, explicit migration';
if(!text.includes(anchor)||!text.includes("+'\\n'+experimentConditions+'\\n'+nodeScene"))throw new Error('Unexpected helper anchors');
text=text.replace(anchor,'\n'+instruction+anchor);
text=text.replace("+'\\n'+experimentConditions+'\\n'+nodeScene","+'\\n'+experimentConditions+'\\n'+factConsistency+'\\n'+nodeScene");
await writeFile(file,text);
