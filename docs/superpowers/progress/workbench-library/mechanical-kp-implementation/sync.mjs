import {readFile,mkdir,copyFile,access} from 'node:fs/promises';
import {join} from 'node:path';
const dir='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/mechanical-kp-implementation';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
for(const file of JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'))){
 const mode=process.argv[2],source=mode==='sync'?join(dir,'staged',file):join(app,file),destination=mode==='sync'?join(app,file):join(dir,mode,file);
 try{await access(source);}catch{if(mode==='before'||mode==='staged')continue;throw new Error('Missing '+source);}
 await mkdir(join(destination,'..'),{recursive:true});await copyFile(source,destination);
}
console.log(process.argv[2]+' manifest files');
