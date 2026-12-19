import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root='D:/proj/learning_stack', evidence=root+'/docs/superpowers/progress/d-workspace-consolidation';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const base='http://127.0.0.1:4450';
const response=await fetch(base+'/learn/courses/cfa--level-1');
if(!response.ok)throw Error('Course route failed: '+response.status);
const bytes=Buffer.from(await response.arrayBuffer()),html=bytes.toString('utf8');
const expected=await fs.readFile(root+'/apps/learning-studio/dist/web/index.html');
if(sha(bytes)!==sha(expected))throw Error('Served index differs from D build');
const checks=[{url:response.url,sha256:sha(bytes),matchesD:true}];
for(const asset of [...html.matchAll(/(?:src|href)="(\/assets\/[^"\s]+)"/g)].map(match=>match[1])) {
  const result=await fetch(base+asset);if(!result.ok)throw Error('Asset failed: '+asset);
  const actual=Buffer.from(await result.arrayBuffer());
  const expectedAsset=await fs.readFile(path.join(root+'/apps/learning-studio/dist/web',asset));
  if(sha(actual)!==sha(expectedAsset))throw Error('Asset differs from D: '+asset);
  checks.push({url:base+asset,sha256:sha(actual),matchesD:true});
}
await fs.writeFile(evidence+'/live-assets.json',JSON.stringify(checks,null,2));
console.log(JSON.stringify(checks));
