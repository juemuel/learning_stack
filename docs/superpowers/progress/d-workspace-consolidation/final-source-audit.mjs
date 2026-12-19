import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root='D:/proj/learning_stack', app=root+'/apps/learning-studio', evidence=root+'/docs/superpowers/progress/d-workspace-consolidation';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest=JSON.parse(await fs.readFile(evidence+'/source-manifest.json','utf8'));
const inventory=JSON.parse(await fs.readFile(evidence+'/inventory.json','utf8'));
const approvedDeltas=new Set(['README.md','vitest.config.ts','tests/prompts/prompt-compiler.test.ts']);
const records=[];
for(const item of manifest){
 const actual=hash(await fs.readFile(app+'/'+item.file));
 if(actual!==item.afterHash&&!approvedDeltas.has(item.file))throw Error('Unexpected D source change: '+item.file);
 records.push({file:item.file,sha256:actual,reviewedDelta:actual!==item.afterHash});
}
const inventoryFiles=inventory.files??inventory.entries;
for(const item of inventoryFiles){
 if(!item.cSha256)continue;
 const actual=hash(await fs.readFile(inventory.roots.C+'/'+item.path));
 if(actual!==item.cSha256)throw Error('Historical C source changed: '+item.path);
}
for(const file of ['AGENTS.md','scripts/start-learning-studio.ps1','apps/learning-studio/tests/scripts/local-workspace-start.test.ts','apps/learning-studio/tests/prompts/fixtures/committed-original-bundles.json'])records.push({file,sha256:hash(await fs.readFile(root+'/'+file)),newReviewedFile:true});
await fs.writeFile(evidence+'/final-source-hashes.json',JSON.stringify(records,null,2));
console.log(JSON.stringify({sourceFiles:manifest.length,historicalCUnchanged:true,reviewedDeltas:records.filter(item=>item.reviewedDelta).map(item=>item.file),additionalReviewedFiles:4}));
