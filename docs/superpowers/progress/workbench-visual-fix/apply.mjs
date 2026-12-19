import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-visual-fix';
const css=await fs.readFile(`${evidence}/visual-fix.css`,'utf8');
const roots=['C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio','D:/proj/learning_stack/apps/learning-studio'];
const prepared=[];
for(const [index,root] of roots.entries()) {
 for(const file of ['src/web/styles.css','src/web/pages/CourseDetailPage.tsx']) {
  const before=await fs.readFile(`${root}/${file}`,'utf8');
  let after;
  if(file.endsWith('.css')) { assert.ok(!before.includes('Workbench controls and result strip')); after=before+'\n'+css; }
  else { const needle='return (\n    <section>'; const normalized=before.replace(/\r\n/g,'\n'); assert.equal(normalized.split(needle).length,2); after=normalized.replace(needle,'return (\n    <section className="course-detail-page">'); }
  const label=`${index}-${file.split('/').at(-1)}`;
  await fs.writeFile(`${evidence}/before-${label}`,before);
  await fs.writeFile(`${evidence}/after-${label}`,after);
  prepared.push({root,file,before,after});
 }
}
if(process.argv.includes('--apply')) for(const item of prepared) await fs.writeFile(`${item.root}/${item.file}`,item.after);
const manifest=prepared.map(({root,file,before,after})=>({root,file,beforeHash:createHash('sha256').update(before).digest('hex'),afterHash:createHash('sha256').update(after).digest('hex'),applied:process.argv.includes('--apply')}));
await fs.writeFile(`${evidence}/manifest.json`,JSON.stringify(manifest,null,2));
console.log(JSON.stringify(manifest));
