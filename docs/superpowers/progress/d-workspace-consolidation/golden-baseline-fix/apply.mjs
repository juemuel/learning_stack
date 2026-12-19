import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const app='D:/proj/learning_stack/apps/learning-studio',progress='D:/proj/learning_stack/docs/superpowers/progress';
const evidence=progress+'/d-workspace-consolidation/golden-baseline-fix';
const test='tests/prompts/prompt-compiler.test.ts',original='tests/prompts/fixtures/committed-requests.json',input='tests/prompts/fixtures/committed-original-bundles.json';
for(const file of [test,original]){await mkdir(join(evidence,'before',file,'..'),{recursive:true});await copyFile(join(app,file),join(evidence,'before',file));}
const profiles={};for(const profile of ['accepted','development'])profiles[profile]=JSON.parse(await readFile(progress+'/workbench-library/backend/before/src/modules/prompts/defaults/'+profile+'.json','utf8'));
const fixture=JSON.parse(await readFile(join(app,original),'utf8'));
await writeFile(join(app,input),JSON.stringify({sources:fixture.sources,profiles},null,2)+'\n');
const path=join(app,test);let text=await readFile(path,'utf8');
text=text.replace('import committedRequests from "./fixtures/committed-requests.json";','import committedRequests from "./fixtures/committed-requests.json";\nimport committedOriginalBundles from "./fixtures/committed-original-bundles.json";');
const before=' const snapshots=createPromptSnapshot(profile==="accepted"?ACCEPTED_PROMPTS:DEVELOPMENT_PROMPTS);';
if(!text.includes(before))throw new Error('Missing original baseline snapshot anchor');
text=text.replace(before,' // These requests are independently captured original-commit oracles, not current editable defaults.\n expect(committedOriginalBundles.sources[profile]).toBe(committedRequests.sources[profile]);\n const snapshots=createPromptSnapshot(validatePromptBundle(committedOriginalBundles.profiles[profile]));');
const anchor='import { AiOutlineGenerator }';
if(!text.includes(anchor))throw new Error('Missing current compiler test insertion anchor');
const regression=`it.each(["accepted","development"] as const)("current %s requests preserve all original fields outside exactly three versioned checkpoint blocks",profile=>{
 const snapshot=createPromptSnapshot(profile==="accepted"?ACCEPTED_PROMPTS:DEVELOPMENT_PROMPTS);
 const guided=new Set(["activity-draft","activity-editor","activity-assessment"]);
 for(const node of PROMPT_NODE_IDS){
  const entry=committedRequests.profiles[profile][node],request=compilePromptRequest(node,entry.context,snapshot);
  const expectedBlocks=guided.has(node)?1:0;
  expect(request.system.match(/\\[progressive-checkpoints-v1\\]/g)?.length??0,node).toBe(expectedBlocks);
  expect(request.system.match(/\\[\\/progressive-checkpoints-v1\\]/g)?.length??0,node).toBe(expectedBlocks);
  const blocks=request.system.match(/\\n\\[progressive-checkpoints-v1\\][\\s\\S]*?\\[\\/progressive-checkpoints-v1\\]/g)??[];
  expect(blocks.length,node).toBe(expectedBlocks);
  const baseline={...request,system:request.system.replace(/\\n\\[progressive-checkpoints-v1\\][\\s\\S]*?\\[\\/progressive-checkpoints-v1\\]/g,"")};
  expect(baseline,node).toEqual(entry.request);
 }
});
`;
text=text.replace(anchor,regression+anchor);await writeFile(path,text);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const oldHash=sha(await readFile(join(evidence,'before',original))),newHash=sha(await readFile(join(app,original)));
if(oldHash!==newHash||newHash!=='8a434fce3c3b4adaf5202de946345281fc84c809f46cf45dfad0d3cd27a3c7b8')throw new Error('Original oracle bytes changed');
const rows=[];
for(const file of [test,input,original]){await mkdir(join(evidence,'after',file,'..'),{recursive:true});await copyFile(join(app,file),join(evidence,'after',file));rows.push({path:file,afterHash:sha(await readFile(join(app,file))),changed:file!==original});}
await writeFile(join(evidence,'manifest.json'),JSON.stringify(rows,null,2));
console.log('Original oracle preserved; frozen historical bundle inputs and bounded current production compiler regression installed');
