import {readFile,writeFile} from 'node:fs/promises';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course';
const detail=JSON.parse(await readFile(root+'/round-1-attempt-1/ai-course-outline.json','utf8'));
const decoded=JSON.parse(detail.raw);
const changes=[];
function compare(before,after,path='learningDesign'){
 if(JSON.stringify(before)===JSON.stringify(after))return;
 if(before!==null&&after!==null&&typeof before==='object'&&typeof after==='object'){
  for(const key of new Set([...Object.keys(before),...Object.keys(after)]))compare(before[key],after[key],path+'.'+key);
 }else changes.push({path,before,after,beforeType:typeof before,afterType:typeof after});
}
compare(detail.input.approvedContract,decoded.teachingNorms.learningDesign);
await writeFile(root+'/outline-differences.json',JSON.stringify(changes,null,2));
console.log(JSON.stringify(changes,null,2));
