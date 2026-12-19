import fs from 'node:fs';import assert from 'node:assert/strict';
const e='D:/proj/learning_stack/docs/superpowers/progress/d-workspace-consolidation';
const install=fs.readFileSync(e+'/install-operations.mjs','utf8'),consolidate=fs.readFileSync(e+'/consolidate.mjs','utf8');
const sectionLine=install.split('\n').find(line=>line.includes('const localSection='));
const literal=sectionLine.match(/\.replace\((\/.*\/),/)[1];
const pattern=Function('return '+literal)();
const original=fs.readFileSync(e+'/operations-staging/README-start.md','utf8');
const cleaned=original.replace(pattern,'\n');
assert(!cleaned.includes('本段为 README 合入候选'));
assert(cleaned.includes('固定 D 盘启动 Learning Studio'));
for(const script of [install,consolidate]){
 assert(script.includes("flag:item.before===null?'wx':'w'"));
 assert(script.includes('concurrent edit before write:'));
}
fs.writeFileSync(e+'/operations-rereview-check.json',JSON.stringify({readmeDisclaimerRemoved:true,readmeInstructionsRetained:true,newFilesWxBoth:true,eachWriteHashRecheckedBoth:true},null,2));
