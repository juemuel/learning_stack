import {readFile,writeFile,mkdir} from 'node:fs/promises';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const dir='D:/proj/learning_stack/docs/superpowers/progress/contract-prompt-consistency';
const input=JSON.parse(await readFile(dir+'/flow-87e799ef-15c2-4efa-a73d-30e703588dab/activity-final-gate.json','utf8')).input;
await mkdir(app+'/tests/adaptive/fixtures',{recursive:true});
await writeFile(app+'/tests/adaptive/fixtures/exclusion-disclaimer-real.json',JSON.stringify({context:input.context,payload:input.payload},null,2),{flag:'wx'});
const test=`import {it,expect} from 'vitest';
import fixture from './fixtures/exclusion-disclaimer-real.json';
import {validateActivity} from '../../src/modules/adaptive/adaptive-quality-gate.js';
import type {ActivityContext,GeneratedActivity} from '../../src/modules/adaptive/adaptive-generator.js';
function sample(){const context=structuredClone(fixture.context) as ActivityContext; const payload=structuredClone(fixture.payload) as GeneratedActivity;payload.activity.questionBindings.find(b=>b.questionId==='slot_0-q3')!.required=false;return {context,payload};}
function warning(payload:GeneratedActivity,text:string){for(const block of payload.activity.contentBlocks)if(block.type==='summary')block.points=block.points.map(p=>p.includes('请勿用于实盘交易')?text:p);}
it('accepts the actual prohibition disclaimer without changing its text',async()=>{const {context,payload}=sample();const before=structuredClone(payload);const gate=await validateActivity(context,payload);expect(gate.ok).toBe(true);expect(payload).toEqual(before);});
it('still rejects the actual required self-check while correcting only the disclaimer false positive',async()=>{const gate=await validateActivity(fixture.context as ActivityContext,fixture.payload as GeneratedActivity);expect(gate.ok).toBe(false);if(!gate.ok){expect(gate.issues.some(s=>s.includes('self-check'))).toBe(true);expect(gate.issues).not.toContain('excluded section: 实盘交易');}});
it.each(['请勿用于实盘交易。','本内容仅供学习，不得用于实盘交易。','不要用于实盘交易'])('accepts a complete standalone prohibition: %s',async text=>{const {context,payload}=sample();warning(payload,text);expect((await validateActivity(context,payload)).ok).toBe(true);});
it.each(['今天学习实盘交易。','请勿用于实盘交易。接下来讲解实盘交易。','并非请勿用于实盘交易。','不是不得用于实盘交易。','不要照做以下规定：请勿用于实盘交易。','引用“请勿用于实盘交易”。','请勿用于实盘交易之外的用途。'])('keeps positive, reversed, quoted or incomplete matches rejected: %s',async text=>{const {context,payload}=sample();warning(payload,text);const gate=await validateActivity(context,payload);expect(gate.ok).toBe(false);if(!gate.ok)expect(gate.issues).toContain('excluded section: 实盘交易');});
it('does not exempt a heading that mentions an excluded topic',async()=>{const {context,payload}=sample();payload.activity.contentBlocks.push({type:'heading',blockId:'excluded-title',level:2,text:'请勿用于实盘交易'});const gate=await validateActivity(context,payload);expect(gate.ok).toBe(false);if(!gate.ok)expect(gate.issues).toContain('excluded section: 实盘交易');});
it('never combines separate strings into a prohibition',async()=>{const {context,payload}=sample();warning(payload,'请勿用于');payload.activity.contentBlocks.push({type:'prose',blockId:'separate-topic',paragraphs:['实盘交易']});const gate=await validateActivity(context,payload);expect(gate.ok).toBe(false);if(!gate.ok)expect(gate.issues).toContain('excluded section: 实盘交易');});
it('treats exclusion names literally and checks each exclusion separately',async()=>{const {context,payload}=sample();context.learningDesign.contentPolicy.excludedSections=['a+b','市场预测'];warning(payload,'请勿用于a+b。今天讲市场预测。');const gate=await validateActivity(context,payload);expect(gate.ok).toBe(false);if(!gate.ok){expect(gate.issues).not.toContain('excluded section: a+b');expect(gate.issues).toContain('excluded section: 市场预测');}});
`;
await writeFile(app+'/tests/adaptive/exclusion-disclaimer.test.ts',test,{flag:'wx'});
console.log('Wrote only the failing tests and actual fixture; no production implementation change.');
