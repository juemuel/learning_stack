import fs from 'node:fs';import path from 'node:path';import {createRequire}from 'node:module';import crypto from 'node:crypto';
const e='D:/proj/learning_stack/docs/superpowers/progress/d-workspace-consolidation',c='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const {transformWithOxc}=createRequire(path.join(c,'package.json'))('vite');
const diagnostics=[];
for(const file of ['src/web/pages/CourseDetailPage.tsx','tests/web/course-detail-page.test.tsx']){
 try {await transformWithOxc(fs.readFileSync(path.join(e,'ui-staging',file),'utf8'),file,{jsx:{runtime:'automatic'}});} catch(error){diagnostics.push({file,message:error.message});}
}
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const rows=JSON.parse(fs.readFileSync(path.join(e,'ui-hashes.json'),'utf8')).map(row=>({...row,cUnchanged:hash(path.join(c,row.file))===row.c,dUnchanged:hash(path.join('D:/proj/learning_stack/apps/learning-studio',row.file))===row.d}));
fs.writeFileSync(path.join(e,'ui-stage-verification.json'),JSON.stringify({syntaxDiagnostics:diagnostics,originals:rows},null,2));
if(diagnostics.length||rows.some(r=>!r.cUnchanged||!r.dUnchanged))process.exit(1);
