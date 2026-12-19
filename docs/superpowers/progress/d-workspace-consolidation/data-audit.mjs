import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const roots={data:'D:/proj/learning_stack/data',runtime:'D:/proj/learning_stack/.learning-studio/cfa-adaptive'};
const evidence='D:/proj/learning_stack/docs/superpowers/progress/d-workspace-consolidation';
const hashes={};
async function walk(root,dir,prefix){for(const entry of await fs.readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())await walk(root,file,prefix);else if(entry.isFile())hashes[prefix+'/'+path.relative(root,file).replaceAll('\\','/')]=createHash('sha256').update(await fs.readFile(file)).digest('hex');}}
for(const [prefix,root] of Object.entries(roots))await walk(root,root,prefix);
const mode=process.argv[2]??'before';
await fs.writeFile(`${evidence}/data-${mode}.json`,JSON.stringify(hashes,null,2));
if(mode==='before')console.log(JSON.stringify({count:Object.keys(hashes).length,data:Object.keys(hashes).filter(key=>key.startsWith('data/')).length,runtime:Object.keys(hashes).filter(key=>key.startsWith('runtime/')).length}));
else {const before=JSON.parse(await fs.readFile(`${evidence}/data-before.json`,'utf8'));const diff={original:Object.keys(before).length,changed:Object.keys(before).filter(key=>hashes[key]!==before[key]),added:Object.keys(hashes).filter(key=>!(key in before))};await fs.writeFile(`${evidence}/data-${mode}-diff.json`,JSON.stringify(diff,null,2));console.log(JSON.stringify(diff));}
