import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/course-map-style-merge';
const patch=(await fs.readFile(`${evidence}/user-changes.patch`,'utf8')).replace(/\r\n/g,'\n');
const prepared=[];
for(const part of patch.split('diff --git ').slice(1)) {
  const file=/^a\/apps\/learning-studio\/(\S+)/.exec(part)?.[1];
  assert.ok(['src/web/pages/CourseMapEditorPage.tsx','src/web/styles.css'].includes(file));
  const original=await fs.readFile(`${root}/${file}`,'utf8');
  let result=original.replace(/\r\n/g,'\n');
  for(const hunk of part.split(/^@@ .* @@.*\n/gm).slice(1)) {
    const lines=hunk.split('\n').filter(line=>/^[ +\-]/.test(line));
    const before=lines.filter(line=>line[0]!=='+').map(line=>line.slice(1)).join('\n')+'\n';
    const after=lines.filter(line=>line[0]!=='-').map(line=>line.slice(1)).join('\n')+'\n';
    assert.equal(result.split(before).length,2,`unique exact context required: ${file}`);
    result=result.replace(before,after);
  }
  prepared.push({file,original,result});
}
for(const item of prepared) {
  const label=item.file.split('/').at(-1);
  await fs.writeFile(`${evidence}/before-${label}`,item.original);
  await fs.writeFile(`${evidence}/after-${label}`,item.result);
}
if(process.argv.includes('--apply')) for(const item of prepared) await fs.writeFile(`${root}/${item.file}`,item.result);
const report=prepared.map(item=>({file:item.file,beforeHash:createHash('sha256').update(item.original).digest('hex'),afterHash:createHash('sha256').update(item.result).digest('hex'),applied:process.argv.includes('--apply')}));
await fs.writeFile(`${evidence}/merge-manifest.json`,JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
