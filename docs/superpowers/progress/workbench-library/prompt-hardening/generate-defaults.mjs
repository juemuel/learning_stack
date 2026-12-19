import {readFile,writeFile} from 'node:fs/promises';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/prompt-hardening';
const helper=await readFile(evidence+'/staged/src/modules/prompts/activity-checkpoint-guidance.ts','utf8');
const {withProgressiveCheckpointGuidance}=await import('data:text/javascript,'+encodeURIComponent(helper.replace(/^import type .*\n/m,'').replace('bundle:PromptBundle):PromptBundle','bundle)')));
for(const profile of ['accepted','development']){
 const bundle=JSON.parse(await readFile(evidence+'/before/src/modules/prompts/defaults/'+profile+'.json','utf8'));
 const next=withProgressiveCheckpointGuidance(bundle);
 const editable=new Set(['activity-draft.system.guidance','activity-editor.system.guidance','activity-assessment.system.01.guidance']);
 for(const key of Object.keys(bundle.texts))if(!editable.has(key)&&next.texts[key]!==bundle.texts[key])throw Error('Unexpected changed part '+key);
 await writeFile(evidence+'/staged/src/modules/prompts/defaults/'+profile+'.json',JSON.stringify(next,null,2)+'\n');
}
console.log('Generated two defaults from the pure helper; only three editable parts changed');
