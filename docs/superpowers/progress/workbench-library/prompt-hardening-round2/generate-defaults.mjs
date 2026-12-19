import {readFile,writeFile} from 'node:fs/promises';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/prompt-hardening-round2';
const helper=await readFile(evidence+'/staged/src/modules/prompts/activity-checkpoint-guidance.ts','utf8');
const {withProgressiveCheckpointGuidance}=await import('data:text/javascript,'+encodeURIComponent(helper.replace(/^import type .*\n/m,'').replace('bundle:PromptBundle):PromptBundle','bundle)')));
const audit=[];
for(const profile of ['accepted','development']){
 const bundle=JSON.parse(await readFile(evidence+'/before/src/modules/prompts/defaults/'+profile+'.json','utf8'));
 const next=withProgressiveCheckpointGuidance(bundle);
 const editable=new Set(['activity-draft.system.guidance','activity-editor.system.guidance','activity-assessment.system.01.guidance']);
 const changed=Object.keys(bundle.texts).filter(key=>bundle.texts[key]!==next.texts[key]);
 if(changed.length!==3||changed.some(key=>!editable.has(key)))throw Error('Unexpected default delta');
 const {texts:oldTexts,...oldRest}=bundle,{texts:newTexts,...newRest}=next;
 if(JSON.stringify(oldRest)!==JSON.stringify(newRest))throw Error('Changed schema/layout/profile');
 audit.push({profile,changed,protectedSchemasUnchanged:true,requestLayoutUnchanged:true,idempotent:JSON.stringify(withProgressiveCheckpointGuidance(next))===JSON.stringify(next)});
 await writeFile(evidence+'/staged/src/modules/prompts/defaults/'+profile+'.json',JSON.stringify(next,null,2)+'\n');
}
await writeFile(evidence+'/default-part-audit.json',JSON.stringify(audit,null,2)+'\n');
console.log('Generated defaults; only three editable parts changed per profile');
