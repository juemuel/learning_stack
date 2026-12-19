import {mkdir,copyFile,access} from 'node:fs/promises';
import {join} from 'node:path';
const src='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round2';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
for(const file of process.argv.slice(2)) {
 if(file.includes('..')||! /^(src|tests)\//.test(file))throw Error('Unsafe file');
 const dest=join(app,file),backup=join(src,'before',file);await mkdir(join(backup,'..'),{recursive:true});
 try{await access(backup);}catch{try{await copyFile(dest,backup);}catch{}}
 await mkdir(join(dest,'..'),{recursive:true});await copyFile(join(src,'stage',file),dest);
 await mkdir(join(src,'after',file,'..'),{recursive:true});await copyFile(dest,join(src,'after',file));
}

