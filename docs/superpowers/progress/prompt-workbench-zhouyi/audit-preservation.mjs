import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-zhouyi';
const results=[];
for(const label of ['catalog','runtime']){
  const baseline=JSON.parse(await readFile(`${root}/${label}-before.json`,'utf8'));
  const changed=[],missing=[];
  for(const item of baseline){
    try{
      const hash=createHash('sha256').update(await readFile(item.path)).digest('hex').toUpperCase();
      if(hash!==item.hash.toUpperCase())changed.push(item.path);
    }catch(error){if(error.code==='ENOENT')missing.push(item.path);else throw error;}
  }
  results.push({label,baselineCount:baseline.length,changed,missing});
}
const workspace=await (await fetch('http://127.0.0.1:4450/api/prompt-workbench')).json();
const before=JSON.parse(await readFile(`${root}/workspace-before.json`,'utf8'));
const expectedFile=process.argv[2]??'workspace-revision-audit.json';
if(!['workspace-revision-audit.json','workspace-editor-revision-audit.json'].includes(expectedFile))throw Error('Expected a saved revision audit filename');
const expectedRevision=JSON.parse(await readFile(`${root}/${expectedFile}`,'utf8'));
const pointerPath='D:\\proj\\learning_stack\\.learning-studio\\cfa-adaptive\\prompt-config\\pointer.json';
const pointer=JSON.parse(await readFile(pointerPath,'utf8'));
const savedPointerMatchesReviewedDraft=pointer.activeRevisionId===null&&pointer.draftRevisionId===expectedRevision.draftHash;
for(const item of results){
  item.expectedChanged=item.changed.filter(path=>path===pointerPath&&savedPointerMatchesReviewedDraft);
  item.unexpectedChanged=item.changed.filter(path=>!item.expectedChanged.includes(path));
}
const result={capturedAt:new Date().toISOString(),results,
  activeUnchanged:workspace.active.bundleHash===before.active.bundleHash,
  savedDraftMatchesReviewedRevision:workspace.draft.bundleHash===expectedRevision.draftHash,
  savedPointerMatchesReviewedDraft,
  note:'显式保存草稿更新已有pointer.json指针，并增加草稿历史与新流程记录；保留全部真实变更记录，检查除此之外的旧文件。'};
await writeFile(`${root}/preservation-audit.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));
if(results.some(item=>item.unexpectedChanged.length||item.missing.length)||!result.activeUnchanged||!result.savedDraftMatchesReviewedRevision||!savedPointerMatchesReviewedDraft)process.exitCode=1;
