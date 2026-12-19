import {readFile,writeFile} from 'node:fs/promises';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course';
const cell=v=>String(v??'').replaceAll('|','\\|').replaceAll('\n','<br>');
const table=(h,r)=>['| '+h.map(cell).join(' | ')+' |','| '+h.map(()=> '---').join(' | ')+' |',...r.map(x=>'| '+x.map(cell).join(' | ')+' |')].join('\n');
const out=['# 各轮真实定稿教材','', '下文直接展示已持久化定稿的教材和题目，未替换成手写样本。仅首个活动、未发布；教学质量由用户验收。',''];
for(const n of [1,2,3]){
 let detail;try{detail=JSON.parse(await readFile(`${root}/round-${n}/activity-final-gate.json`,'utf8'));}catch(e){if(e.code==='ENOENT')continue;throw e;}
 const p=detail.output.output??detail.output;
 out.push(`## 第 ${n} 轮：${p.activity.title}`,'',p.activity.purpose,'');
 for(const b of p.activity.contentBlocks){
  switch(b.type){
   case 'heading':out.push(`### ${b.text}`);break;
   case 'prose':case 'paragraph':out.push(...(b.paragraphs??[b.text]).filter(Boolean));break;
   case 'table':out.push(b.caption??'',table(b.headers,b.rows));break;
   case 'callout':out.push(`**${b.title??'提示'}**`,...(b.paragraphs??[b.text]).filter(Boolean));break;
   case 'summary':out.push(b.title?`**${b.title}**`:'',...(b.items??b.points??b.paragraphs??[]).map(x=>typeof x==='string'?`- ${x}`:JSON.stringify(x)));break;
   case 'list':out.push(...b.items.map((x,i)=>`${b.ordered?i+1+'.':'-'} ${x}`));break;
   case 'vocabulary-grid':out.push(table(['术语','说明'],b.entries.map(x=>[x.term,x.meaning??x.definition??JSON.stringify(x)])));break;
   case 'question':case 'question-placeholder':out.push(`练习关联：${b.bindingId??b.questionId??''}`);break;
   default:out.push('```json',JSON.stringify(b,null,2),'```');
  }out.push('');
 }
 out.push('### 题目','');
 for(const [i,q] of p.questions.entries()){
  out.push(`**${i+1}. ${q.prompt}**（${q.type??q.kind}）`,'');
  for(const c of q.choices??[])out.push(`- ${c.id}：${c.text}`);
  out.push('','<details><summary>展开答案与反馈（验收用）</summary>','', '```json',JSON.stringify({correctChoiceId:q.correctChoiceId,correctChoiceIds:q.correctChoiceIds,accepted:q.accepted,feedback:q.feedback},null,2),'```','','</details>','');
 }
 out.push('### 实际教学摘要','',p.teachingSummary,'');
}
await writeFile(`${root}/lesson-preview.md`,out.join('\n'));console.log('lesson-preview.md saved');
