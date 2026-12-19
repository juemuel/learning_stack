import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/prompt-hardening';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const files=JSON.parse(await readFile(join(evidence,'manifest.json'),'utf8'));
for(const file of files){
 const mode=process.argv[2],destination=mode==='sync'?join(app,file):join(evidence,mode,file);
 await mkdir(join(destination,'..'),{recursive:true});await copyFile(mode==='sync'?join(evidence,'staged',file):join(app,file),destination);
}
console.log(process.argv[2]+' '+files.length+' files');
