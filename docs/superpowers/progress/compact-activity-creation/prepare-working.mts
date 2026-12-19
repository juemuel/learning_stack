import {readFile,writeFile} from 'node:fs/promises';
import {createPromptSnapshot,validatePromptBundle} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-bundle.ts';
import {compactPromptRequest} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/compact-request-layout.ts';
const base='D:/proj/learning_stack/docs/superpowers/progress';const dest=base+'/compact-activity-creation';
const previous=JSON.parse(await readFile(base+'/prompt-workbench-zhouyi/contract-adapter-trial-request.json','utf8'));
const bundle=structuredClone(previous.promptBundle);bundle.requestLayout='compact-v1';
bundle.texts['activity-plan.system.guidance']+='\n小活动规划优先：面对零基础需求，不把整个版本所有独立能力塞进第一个 slot。先识别需要分别示范和练习的局部能力，按先后依赖分别安排可学习活动；第一槽只聚焦一个局部能力。明确的活动数量约束仍优先，栏目不等于活动。综合 learningGoal 只在顶层与最后一个范围内教学槽逐字保留，末槽用于已教能力的综合应用，不重新讲整版。每个前置槽只包含本槽能实际完成的局部 coverage，不能为了文字覆盖而声称一槽已教完全部。最终综合槽只验证前面已铺垫的能力，不新增大批概念。无需遵循旧版本一槽惯例，输出新计划而非沿用旧 plan。';
bundle.texts['activity-draft.system.guidance']+='\n按小活动节奏创作：只展开当前局部目标，后面的术语、对象和完整版本任务留给对应槽。讲解短段落逐步推进，生活案例具体且明示虚构；展开必须足以独立操作，不以空洞标题替代解释。题量服从当前目标、契约与剩余预算，不为填满整个版本题量而在首槽重复或超范围出题。';
const editor=bundle.texts['activity-editor.system.guidance'];const start=editor.indexOf('你是当前 Activity');if(start<0)throw new Error('editor anchor');
bundle.texts['activity-editor.system.guidance']=editor.slice(start).replace('重新编写全部检查题，不沿用 draft 的题干与选项组合；','逐题独立求解并检查题干、选项和反馈，缺陷题重新编写；已正确且独立的题可保留。')+'\n本槽只完成局部目标，保留有效的生活化讲解；不重复整版教学，不扩展未来槽内容。符号图示、读序、答案与反馈逐项相互核对，不能同一对象出现互相矛盾的编码。';
validatePromptBundle(bundle);const snapshot=createPromptSnapshot(bundle);await writeFile(dest+'/working-bundle.json',JSON.stringify(bundle,null,2));
const evidence=JSON.parse(await readFile(base+'/prompt-workbench-zhouyi/contract-adapter-extended-editor-timeout.json','utf8'));const request=evidence.request;const projected=compactPromptRequest('activity-editor',request);
const oldUser=JSON.parse(request.user),newUser=JSON.parse(projected.user);
const measure={bundleHash:snapshot.bundleHash,beforeBytes:Buffer.byteLength(request.system+request.user),afterBytes:Buffer.byteLength(projected.system+projected.user),contextEqual:JSON.stringify(oldUser.context)===JSON.stringify(newUser.context),originalSystemPreserved:newUser.originalInstructions===oldUser.originalRequest.system,originalRequestSource:'contract-adapter-extended-editor-timeout.json'};
await writeFile(dest+'/request-measurement.json',JSON.stringify(measure,null,2));await writeFile(dest+'/historical-editor-compact-request.json',JSON.stringify(projected,null,2));console.log(JSON.stringify(measure));

