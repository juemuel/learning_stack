import {readFile,writeFile} from 'node:fs/promises';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-zhouyi';
const evidence=JSON.parse(await readFile(`${root}/round-1/evidence.json`,'utf8'));
const step=id=>evidence.details.find(item=>item.record.templateStepId===id);
const cell=value=>String(value??'').replaceAll('|','\\|').replaceAll('\n','<br>');
const table=(headers,rows)=>['| '+headers.map(cell).join(' | ')+' |','| '+headers.map(()=> '---').join(' | ')+' |',...rows.map(row=>'| '+row.map(cell).join(' | ')+' |')].join('\n');
const contract=step('contract-materialize-and-gate')?.output?.contract;
const outline=step('outline-check')?.output;
const plan=step('plan-gate')?.output;
const final=step('activity-final-gate')?.output;
const run=evidence.run;
const out=['# 周易流程逐步结果','',
  `实际输入：${step('ai:course-contract')?.input?.seed?.seed}`,'',
  '下列内容直接来自本轮持久化响应及系统检查，不额外写教材、不代替原始结果。课程路线和规则中的未指定内容为 AI 候选设计，独立审阅意见另见验收报告。','',
  `运行状态：${run.status}；真实 AI 调用：${run.actualAICalls}；耗时：${run.durationMilliseconds/1000} 秒。仅目标版本首个活动，未发布。`,'',
  `[在工作台打开本轮记录](http://127.0.0.1:4450/author/prompts?flowId=${run.flowId})`,'',
  '## 1 · 课程设计','',contract?.competencyGoal??'无有效设计','',
  contract?table(['阶段','目的','预期证据'],contract.progression.map(item=>[item.stage,item.purpose,item.expectedEvidence.join('；')])):'','',
  '## 2 · 课程大纲','',outline?.title??'无有效大纲','',outline?.description??'','',
  outline?table(['版本','标题','范围'],outline.versionBlueprints.map(item=>[item.id,item.title,item.scope])):'','',
  '## 3 · 首版活动规划','',
  plan?table(['活动','目标','覆盖项'],plan.slots.map(item=>[item.slotId,item.goal,item.requiredCoverage?.join('；')])):'尚无通过检查的活动规划','',
  '## 4–5 · 活动起草与教学编辑','',
  '教学编辑消费的是本次实际初稿与冻结的原始生成请求。详细教材和题目见 [首个活动教材](./lesson-preview.md)；初稿和编辑响应保存在本轮证据文件中。','',
  '## 6 · 题目复核','',
  `条件检查实际结果：${JSON.stringify(step('assessment-condition')?.output??null)}；AI 节点状态：${step('ai:activity-assessment')?.record?.status??'不存在'}。条件不成立时跳过，并不代表已经完成独立教学质量审查。`,'',
  '## 7 · 活动定稿','',
  final?`${final.activity.title}；${final.activity.contentBlocks.length} 个教材块，${final.questions.length} 道题。`:'无通过定稿检查的活动','',
  '## 内部操作实际记录','',
  table(['步骤','状态','耗时(秒)','提示'],run.steps.map(item=>[item.templateStepId,item.status,item.durationMilliseconds==null?'—':item.durationMilliseconds/1000,item.reason??''])),''];
await writeFile(`${root}/flow-preview.md`,out.join('\n'));
console.log('flow-preview.md saved');
