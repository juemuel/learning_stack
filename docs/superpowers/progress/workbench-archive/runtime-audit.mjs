import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root='D:/proj/learning_stack/.learning-studio/cfa-adaptive';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-archive';
const files={};
async function walk(directory){for(const entry of await fs.readdir(directory,{withFileTypes:true})){const absolute=path.join(directory,entry.name);if(entry.isDirectory())await walk(absolute);else if(entry.isFile())files[path.relative(root,absolute).replaceAll('\\','/')]=createHash('sha256').update(await fs.readFile(absolute)).digest('hex');}}
await walk(root);
const label=process.argv[2]??'before';
await fs.writeFile(`${evidence}/runtime-${label}.json`,JSON.stringify(files,null,2));
if(label==='before') console.log(JSON.stringify({label,count:Object.keys(files).length}));
else {const before=JSON.parse(await fs.readFile(`${evidence}/runtime-before.json`,'utf8'));const changed=Object.keys(before).filter(key=>before[key]!==files[key]);const added=Object.keys(files).filter(key=>!(key in before));const report={label,originalFiles:Object.keys(before).length,changed,added};await fs.writeFile(`${evidence}/runtime-${label}-diff.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
