import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join,relative} from 'node:path';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-unified';
const runtime='D:/proj/learning_stack/.learning-studio/cfa-adaptive';
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const expected=JSON.parse(await readFile(join(evidence,'formal-runtime-before.json'),'utf8')) as Array<{path:string,sha256:string}>;
const files:Array<{path:string,sha256:string}>=[];
async function visit(dir:string){for(const entry of await readdir(dir,{withFileTypes:true})){const path=join(dir,entry.name);if(entry.isDirectory())await visit(path);else if(entry.isFile())files.push({path:relative(runtime,path).replaceAll('\\','/'),sha256:sha(await readFile(path))});}}
await visit(runtime);files.sort((a,b)=>a.path.localeCompare(b.path));
const originals=new Map(expected.map(x=>[x.path,x.sha256.toLowerCase()]));
const changed=files.filter(x=>originals.get(x.path)!==x.sha256);
const missing=expected.filter(x=>!files.some(y=>y.path===x.path));
const paths=['/api/health','/api/courses/cfa--level-1/versions','/api/courses/cfa--level-1/versions/v1/details','/api/courses/chinese-metaphysics/versions/v1/details'];
const prior=JSON.parse(await readFile('D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-business/formal-http-after-publish.json','utf8'));
const http:Record<string,unknown>={};
for(const path of paths){const response=await fetch('http://127.0.0.1:4450'+path);const body=await response.json();const responseHash=sha(JSON.stringify(body));http[path]={status:response.status,responseHash,matchesBaseline:responseHash===prior[path].responseHash};}
const workspace=await fetch('http://127.0.0.1:4450/api/prompt-workbench').then(r=>r.json()) as any;
const check={files:files.length,beforeFiles:expected.length,changed:changed.length,missing:missing.length,promptHash:workspace.active.bundleHash,draftPresent:workspace.draft!==null,nodes:workspace.nodes.length,http};
await writeFile(join(evidence,'formal-runtime-after.json'),JSON.stringify(files,null,2));
await writeFile(join(evidence,'formal-check-after.json'),JSON.stringify(check,null,2));
console.log(JSON.stringify(check,null,2));
if(changed.length||missing.length||Object.values(http).some((x:any)=>x.status!==200||!x.matchesBaseline)||workspace.active.bundleHash!=='a8e58378066564619be3217d7c165c6d22d357e249db4d159b7dff1323bbf0a8'||workspace.draft!==null||workspace.nodes.length!==9)process.exitCode=1;
