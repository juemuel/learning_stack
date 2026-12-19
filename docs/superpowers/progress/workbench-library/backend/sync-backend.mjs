import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/backend';
const files=JSON.parse(await readFile(join(evidence,'files.json'),'utf8'));
const mode=process.argv[2];
for(const file of files){
 const target=join(app,file);
 if(mode==='before'||mode==='after'){
  const dest=join(evidence,mode,file);await mkdir(join(dest,'..'),{recursive:true});
  try{await copyFile(target,dest);}catch(e){if(e.code!=='ENOENT')throw e;await writeFile(dest+'.absent','New file\n');}
 }else if(mode==='sync'){
  const source=join(evidence,'staged',file);await mkdir(join(target,'..'),{recursive:true});await copyFile(source,target);
 }else throw Error('Invalid mode');
}
console.log(mode+' '+files.length+' files');
