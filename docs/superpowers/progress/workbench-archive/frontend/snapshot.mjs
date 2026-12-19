import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const root='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio',evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-archive/frontend';
const files=['src/web/api/workbench-library-client.ts','src/web/components/WorkbenchLibrary.tsx','tests/web/workbench-library.test.tsx','tests/web/workbench-archive.test.tsx','tests/web/workbench-archive-client.test.ts'];
const hash=p=>fs.existsSync(p)?crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'):null;
const rows=files.map(file=>{const actual=path.join(root,file),before=path.join(evidence,'before',file),after=path.join(evidence,'after',file);fs.mkdirSync(path.dirname(after),{recursive:true});fs.copyFileSync(actual,after);return {file,before:hash(before),after:hash(after),actual:hash(actual),equal:hash(after)===hash(actual)};});
fs.writeFileSync(path.join(evidence,'manifest.json'),JSON.stringify(rows,null,2));
