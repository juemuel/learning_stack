import {afterEach,expect,it} from 'vitest';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AIAdaptiveGenerator,normalizeActivityOutput} from '../../src/modules/adaptive/ai-adaptive-generator.js';
import {AdaptiveStore} from '../../src/modules/adaptive/adaptive-store.js';
import {examplePromptContext} from '../../src/modules/prompts/prompt-examples.js';
import {activity} from './adaptive-fixtures.js';
const encoded='kp-utf8-e4b8ad',tagChange={path:'questions[0].knowledgePointIds[0]',from:'中',to:encoded};
const roots:string[]=[];
afterEach(async()=>{await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true,maxRetries:10})));});
const tags=(...ids:unknown[])=>({questions:[{knowledgePointIds:ids}]});
it('normalization encodes exact tags across questions while preserving all other fields, input and duplicates',()=>{
 const input={activity:{body:'中'},questions:[{id:'q1',prompt:'中',correctChoiceId:'中',knowledgePointIds:['中','legal.id:1','中']},{id:'q2',knowledgePointIds:['中','e\u0301','é']}],teachingSummary:'中'};
 const before=structuredClone(input),result=normalizeActivityOutput(input) as any;
 expect(result.payload).toEqual({...input,questions:[{...input.questions[0],knowledgePointIds:[encoded,'legal.id:1',encoded]},{...input.questions[1],knowledgePointIds:[encoded,'kp-utf8-65cc81','kp-utf8-c3a9']}]});
 expect(input).toEqual(before);expect(result.changes[0]).toEqual(tagChange);
 expect(result.changes).toHaveLength(5);
 expect(normalizeActivityOutput(result.payload)).toEqual({payload:result.payload,changes:[]});
});
it('legal IDs are retained, while interior whitespace is losslessly encoded without trimming',()=>{
 expect(normalizeActivityOutput(tags('legal-1','a'.repeat(128)))).toEqual({payload:tags('legal-1','a'.repeat(128)),changes:[]});
 const result=normalizeActivityOutput(tags(' 中 ')) as any;
 expect(result.payload.questions[0].knowledgePointIds).toEqual(['kp-utf8-20e4b8ad20']);
});
it.each([['empty',''],['whitespace',' \t'],['null',null],['number',3],['object',{}],['unpaired surrogate','\ud800'],['overlength input','a'.repeat(129)],['overlength encoding','中'.repeat(21)]])('rejects %s with the exact element path and no input mutation',(_,value)=>{
 const input=tags(value),before=structuredClone(input);
 expect(()=>normalizeActivityOutput(input)).toThrow('questions[0].knowledgePointIds[0]');expect(input).toEqual(before);
});
it.each([['missing',undefined],['wrong type','中'],['array too long',Array(101).fill('a')]])('rejects %s tag array without supplying or deleting data',(_,value)=>{
 const input={questions:[value===undefined?{}:{knowledgePointIds:value}]};
 expect(()=>normalizeActivityOutput(input)).toThrow('questions[0].knowledgePointIds');
});
it.each([{ids:[encoded,'中']},{ids:['中',encoded]}])('rejects encoded/unchanged legal collisions regardless of order: %j',({ids})=>{
 expect(()=>normalizeActivityOutput({questions:ids.map(id=>({knowledgePointIds:[id]}))})).toThrow('collision');
});
it('combines missing flags and tag conversions under the 500-event ceiling and rejects the 501st atomically',()=>{
 const question={type:'short-answer',knowledgePointIds:['中']};
 const accepted={questions:Array.from({length:250},()=>structuredClone(question))};
 expect(normalizeActivityOutput(accepted).changes).toHaveLength(500);
 const rejected={questions:[...accepted.questions,{knowledgePointIds:['中']}]},before=structuredClone(rejected);
 expect(()=>normalizeActivityOutput(rejected)).toThrow('questions[250].knowledgePointIds[0]');expect(rejected).toEqual(before);
});
it('accepts the exact 60-byte reversible encoding boundary',()=>{
 expect((normalizeActivityOutput(tags('中'.repeat(20))) as any).payload.questions[0].knowledgePointIds[0]).toHaveLength(128);
});
async function setup(){const root=await mkdtemp(join(tmpdir(),'mechanical-tags-'));roots.push(root);return {root,store:new AdaptiveStore(root),job:'adapt-job-'+ 'd'.repeat(16)};}
it('store preserves raw-first, new codec version, original raw and immutable wx audits',async()=>{
 const {root,store,job}=await setup();
 await expect(store.captureNormalization(job,1,[tagChange])).rejects.toThrow('preserved raw');
 await store.captureRaw(job,1,'raw 中');
 await store.captureNormalization(job,1,[tagChange]);
 const file=join(root,'adaptive-diagnostics',job,'1.normalization.json'),bytes=await readFile(file,'utf8');
 expect(JSON.parse(bytes)).toEqual({ruleVersion:'adaptive-mechanical-metadata-v2',changes:[tagChange]});
 expect(await readFile(join(root,'adaptive-diagnostics',job,'1.txt'),'utf8')).toBe('raw 中');
 await expect(store.captureNormalization(job,1,[tagChange])).rejects.toMatchObject({code:'EEXIST'});
 expect(await readFile(file,'utf8')).toBe(bytes);
 await store.captureRaw(job,2,'legacy');
 await store.captureNormalization(job,2,[{path:'questions[0].aiEnhanceFeedback',from:'missing',to:false}]);
 expect(JSON.parse(await readFile(join(root,'adaptive-diagnostics',job,'2.normalization.json'),'utf8')).ruleVersion).toBe('adaptive-short-answer-no-ai-default-v1');
});
it.each([
 {path:'activity.title'}, {path:'questions[0].knowledgePointIds'}, {path:'questions[01].knowledgePointIds[0]'}, {path:'questions[500].knowledgePointIds[0]'}, {path:'questions[0].knowledgePointIds[100]'},
 {from:'legal-id'}, {from:''}, {from:null}, {from:'\ud800'}, {from:'中'.repeat(21)}, {to:'forged-valid-id'}, {to:'kp-utf8-E4B8AD'}, {extra:true}
])('audit rejects forged codec event %j before writing',async invalid=>{
 const {root,store,job}=await setup();await store.captureRaw(job,1,'raw');
 await expect(store.captureNormalization(job,1,[{...tagChange,...invalid}] as any)).rejects.toThrow('invalid normalization');
 await expect(readFile(join(root,'adaptive-diagnostics',job,'1.normalization.json'))).rejects.toMatchObject({code:'ENOENT'});
});
it('store rejects more than 500 combined tag and legacy audit events',async()=>{
 const {store,job}=await setup();await store.captureRaw(job,1,'raw');
 const changes:any[]=[...Array.from({length:500},(_,i)=>({...tagChange,path:`questions[${i}].knowledgePointIds[0]`})),{path:'questions[0].aiEnhanceFeedback',from:'missing',to:false}];
 await expect(store.captureNormalization(job,1,changes)).rejects.toThrow('invalid normalization');
});
function fixture(symbolic=false){
 const ctx:any=structuredClone(examplePromptContext('activity-draft'));
 if(symbolic){ctx.learningDesign.courseMode='traditional-symbolic-learning';ctx.slot.goal='分类关系';}
 const output:any=activity(ctx);
 output.questions=[{id:'q',type:'single-choice',prompt:'选择',choices:[{id:'a',text:'甲'},{id:'b',text:'乙'}],correctChoiceId:'a',feedback:{correct:'对',incorrect:'再想'},knowledgePointIds:['中'],reviewable:true}];
 return {ctx,output};
}
it.each([false,true])('production %s pipeline keeps raw and editor input untouched, normalizing only conserved final',async symbolic=>{
 const {ctx,output}=fixture(symbolic),requests:any[]=[],captures:any[]=[],audits:any[]=[];
 const generator=new AIAdaptiveGenerator({complete:async request=>{requests.push(request);return JSON.stringify(output);}},async(raw,metadata)=>{captures.push({raw,metadata});},async changes=>{audits.push(changes);});
 const result=await generator.generateActivity(ctx);
 expect(result.questions[0].knowledgePointIds).toEqual([encoded]);expect(audits).toEqual([[tagChange]]);
 expect(requests).toHaveLength(symbolic?3:2);expect(JSON.parse(requests[1].user).draft.questions[0].knowledgePointIds).toEqual(['中']);
 expect(captures.every(c=>JSON.parse(c.raw).questions[0].knowledgePointIds[0]==='中')).toBe(true);
});
it('assessment identity changes stop before tag normalization',async()=>{
 const {ctx,output}=fixture(true),changed=structuredClone(output);changed.questions[0].id='changed';let calls=0;const audits:any[]=[];
 const generator=new AIAdaptiveGenerator({complete:async()=>JSON.stringify(++calls===3?changed:output)},async()=>{},async diff=>{audits.push(diff);});
 await expect(generator.generateActivity(ctx)).rejects.toThrow('preserved');expect(audits).toEqual([]);
});
it('actual tag audit wx write failure prevents production candidate return',async()=>{
 const {root,store,job}=await setup(),{ctx,output}=fixture();
 const provider=new AIAdaptiveGenerator({complete:async()=>JSON.stringify(output)},(raw,metadata)=>store.captureRaw(job,1,raw,metadata?{...metadata,inputHash:'1'.repeat(64)}:undefined),async changes=>{
  await store.captureNormalization(job,1,changes);await store.captureNormalization(job,1,changes);
 });
 await expect(provider.generateActivity(ctx)).rejects.toMatchObject({code:'EEXIST'});
 expect(JSON.parse(await readFile(join(root,'adaptive-diagnostics',job,'1.normalization.json'),'utf8')).changes).toEqual([tagChange]);
});
