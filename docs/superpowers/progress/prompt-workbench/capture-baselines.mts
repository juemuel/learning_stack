import fs from 'node:fs';
import {examplePromptContext} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-examples.ts';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench';const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const fixtures:any={};
for(const profile of ['accepted','development']){
 const adaptive=await import('file:///'+root+'/original/'+profile+'/adaptive-oracle.ts');const ctx:any=examplePromptContext('activity-draft');const original=adaptive.buildActivityRequest(ctx);const editorCtx:any=examplePromptContext('activity-editor');editorCtx.originalRequest=original;
 const items:any={};
 const add=(node:string,context:any,request:any)=>items[node]={context,request};
 add('activity-plan',examplePromptContext('activity-plan'),adaptive.buildPlanRequest(examplePromptContext('activity-plan')));
 add('activity-draft',ctx,original);
 add('activity-editor',editorCtx,adaptive.buildActivityEditorRequest(ctx,editorCtx.draft,original));
 const assessment:any=examplePromptContext('activity-assessment');assessment.originalRequest=original;add('activity-assessment',assessment,adaptive.buildActivityAssessmentReviewRequest(original,assessment.edited));
 for(const [node,file,klass,method]of [['course-contract','contract','AiContractGenerator','generate'],['learning-design','design','AiLearningDesignGenerator','generate'],['course-outline','outline','AiOutlineGenerator','generate'],['version-content','version','OneShotVersionGenerator','generate'],['answer-judge','judge','AiAnswerJudge','judge']]){
  const m=await import('file:///'+root+'/original/'+profile+'/'+file+'-oracle.ts');const context=examplePromptContext(node as any);let captured:any;const g=new m[klass]({complete:async(request:any)=>{captured=request;throw new Error('ORACLE_CAPTURE_ONLY');}});
  try{await g[method](context);}catch(e){if((e as Error).message!=='ORACLE_CAPTURE_ONLY')throw e;}
  add(node,context,captured);
 }
 fixtures[profile]=items;
}
fs.mkdirSync(app+'/tests/prompts/fixtures',{recursive:true});fs.writeFileSync(app+'/tests/prompts/fixtures/committed-requests.json',JSON.stringify({sources:{accepted:'3653eb9b',development:'0f432042'},profiles:fixtures},null,2)+'\n');
console.log('Captured 18 real original committed requests without any gateway external call');

