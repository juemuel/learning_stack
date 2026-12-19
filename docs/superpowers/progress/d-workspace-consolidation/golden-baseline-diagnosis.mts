import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
const app='D:/proj/learning_stack/apps/learning-studio',evidence='D:/proj/learning_stack/docs/superpowers/progress';
const {compilePromptRequest}=await import(pathToFileURL(app+'/src/modules/prompts/prompt-compiler.ts').href);
const {createPromptSnapshot,ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS}=await import(pathToFileURL(app+'/src/modules/prompts/prompt-bundle.ts').href);
const fixtureBytes=await readFile(app+'/tests/prompts/fixtures/committed-requests.json'),fixture=JSON.parse(fixtureBytes.toString('utf8'));
const sha=(bytes:any)=>createHash('sha256').update(bytes).digest('hex');
const current:any[]=[],frozen:any[]=[],sources:any[]=[];
for(const profile of ['accepted','development']){
 const path=evidence+'/workbench-library/backend/before/src/modules/prompts/defaults/'+profile+'.json';
 const bytes=await readFile(path),bundle=JSON.parse(bytes.toString('utf8'));
 const snapshot=createPromptSnapshot(bundle);sources.push({profile,path,sha256:sha(bytes),bundleHash:snapshot.bundleHash,sourceCommit:fixture.sources[profile]});
 const currentSnapshot=createPromptSnapshot(profile==='accepted'?ACCEPTED_PROMPTS:DEVELOPMENT_PROMPTS);
 for(const [node,entry] of Object.entries(fixture.profiles[profile]) as any){
  const original=compilePromptRequest(node,entry.context,snapshot),now=compilePromptRequest(node,entry.context,currentSnapshot);
  frozen.push({profile,node,matchesGolden:isDeepStrictEqual(original,entry.request)});
  const stripped={...now,system:now.system.replace(/\n\[progressive-checkpoints-v1\][\s\S]*?\[\/progressive-checkpoints-v1\]/g,'')};
  current.push({profile,node,matchesGolden:isDeepStrictEqual(now,entry.request),userMatches:now.user===entry.request.user,onlyAddedReviewedCheckpointBlock:isDeepStrictEqual(stripped,entry.request)});
 }
}
const data={fixtureSha256:sha(fixtureBytes),sources,frozenMatches:frozen.filter(x=>x.matchesGolden).length,frozenTotal:frozen.length,currentMismatches:current.filter(x=>!x.matchesGolden),allCurrentRequestsMatchOutsideReviewedBlock:current.every(x=>x.onlyAddedReviewedCheckpointBlock),frozen};
await writeFile(evidence+'/d-workspace-consolidation/golden-baseline-diagnosis.json',JSON.stringify(data,null,2));console.log(JSON.stringify(data,null,2));
