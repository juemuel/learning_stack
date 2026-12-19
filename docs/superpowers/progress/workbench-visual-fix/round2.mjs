import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const e='D:/proj/learning_stack/docs/superpowers/progress/workbench-visual-fix';
const css=await fs.readFile(`${e}/visual-fix.css`,'utf8');
for(const [i,root] of ['C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio','D:/proj/learning_stack/apps/learning-studio'].entries()) {
 const path=`${root}/src/web/styles.css`,current=await fs.readFile(path,'utf8');
 assert.equal(current,await fs.readFile(`${e}/after-${i}-styles.css`,'utf8'));
 const after=(await fs.readFile(`${e}/before-${i}-styles.css`,'utf8'))+'\n'+css;
 await fs.writeFile(path,after); await fs.writeFile(`${e}/after-${i}-styles.css`,after);
}
console.log('round2 exact-source check and CSS update complete');
