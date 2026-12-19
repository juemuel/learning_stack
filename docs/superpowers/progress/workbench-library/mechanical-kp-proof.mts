import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-library';
const {normalizeActivityOutput}=await import(pathToFileURL(app+'/src/modules/adaptive/ai-adaptive-generator.ts').href);
const {validateActivity}=await import(pathToFileURL(app+'/src/modules/adaptive/adaptive-quality-gate.ts').href);
const {questionSchema}=await import(pathToFileURL(app+'/src/shared/version-contracts.ts').href);
const step=JSON.parse(await readFile(evidence+'/flow-ff13af35-8add-435a-b8a7-4e3fe63fc03a/activity-final-gate.json','utf8'));
const original=step.input.payload;
const prefix='kp-utf8-',legal=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
// Diagnostic prototype only. Not imported by product code, never writes a flow.
function convert(payload:any){
 const output=structuredClone(payload),owners=new Map<string,string>(),changes:any[]=[];
 for(const q of output.questions){
  if(!Array.isArray(q.knowledgePointIds)||q.knowledgePointIds.length>100)throw new Error('invalid tag array');
  for(const raw of q.knowledgePointIds){
   if(typeof raw!=='string'||!raw.trim()||raw.length>128)throw new Error('invalid tag value');
   if(legal.test(raw))owners.set(raw,raw);
  }
 }
 for(const [qi,q] of output.questions.entries())q.knowledgePointIds=q.knowledgePointIds.map((raw:string,ki:number)=>{
  if(legal.test(raw))return raw;
  const bytes=Buffer.from(raw,'utf8');
  if(bytes.toString('utf8')!==raw)throw new Error('invalid unicode');
  const encoded=prefix+bytes.toString('hex');
  if(!legal.test(encoded))throw new Error('encoded tag exceeds 128');
  const owner=owners.get(encoded);
  if(owner!==undefined&&owner!==raw)throw new Error('tag collision');
  owners.set(encoded,raw);
  assert.equal(Buffer.from(encoded.slice(prefix.length),'hex').toString('utf8'),raw);
  changes.push({path:`questions[${qi}].knowledgePointIds[${ki}]`,from:raw,to:encoded});
  return encoded;
 });
 return {payload:output,changes};
}
const normalized=normalizeActivityOutput(original);
assert.deepEqual(normalized.payload,original);
assert.equal(normalized.changes.length,0);
const schemaBefore=original.questions.flatMap((q:any,i:number)=>{
 const parsed=questionSchema.safeParse(q);
 return parsed.success?[]:parsed.error.issues.map((issue:any)=>({question:i,path:issue.path,message:issue.message}));
});
const candidate=convert(original);
for(const q of candidate.payload.questions)assert.equal(questionSchema.safeParse(q).success,true);
const withoutTags=(payload:any)=>({...payload,questions:payload.questions.map(({knowledgePointIds,...q}:any)=>q)});
assert.deepEqual(withoutTags(candidate.payload),withoutTags(original));
assert.deepEqual(convert(candidate.payload).payload,candidate.payload);
const gateBefore=await validateActivity(step.input.context,original,{published:[],semanticReviewer:null});
const gateAfter=await validateActivity(step.input.context,candidate.payload,{published:[],semanticReviewer:null});
assert.equal(gateBefore.ok,false);assert.equal(gateAfter.ok,true);
const one=(ids:any[])=>({questions:[{knowledgePointIds:ids}]});
const repeated=convert(one(['规则甲','规则甲','kp.core:1']));
assert.equal(repeated.payload.questions[0].knowledgePointIds[0],repeated.payload.questions[0].knowledgePointIds[1]);
assert.equal(repeated.payload.questions[0].knowledgePointIds[2],'kp.core:1');
const collision=prefix+Buffer.from('规则甲').toString('hex');
const failures:any[]=[];
for(const [name,ids] of [['empty',['']],['whitespace',['  ']],['non-string',[1]],['unpaired-surrogate',['\ud800']],['input-overlength',['a'.repeat(129)]],['encoding-overlength',['中'.repeat(21)]],['legal-prefix-collision',['规则甲',collision]],['array-overlength',Array(101).fill('a')]] as const){
 assert.throws(()=>convert(one([...ids])));failures.push({name,result:'rejected'});
}
const crossQuestion=convert({questions:[{knowledgePointIds:['规则甲']},{knowledgePointIds:['规则甲']}]});
assert.equal(crossQuestion.payload.questions[0].knowledgePointIds[0],crossQuestion.payload.questions[1].knowledgePointIds[0]);
const findings={sourceFlow:step.flowId,originalSchemaIssues:schemaBefore,currentNormalizerChanges:normalized.changes,prototypeChanges:candidate.changes,originalGate:gateBefore,prototypeGate:{...gateAfter,value:undefined},nonTagFieldsUnchanged:true,idempotent:true,sharedTagAcrossQuestions:true,legalTagsPreserved:true,rejections:failures,scope:'diagnostic-only; deterministic gate pass is not teaching acceptance or publication'};
await writeFile(evidence+'/mechanical-kp-proof.json',JSON.stringify(findings,null,2));
console.log(JSON.stringify(findings,null,2));
