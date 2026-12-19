import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createPromptSnapshot} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-bundle.ts';
const dir='D:/proj/learning_stack/docs/superpowers/progress/contract-prompt-consistency';
const saved=JSON.parse(await readFile(dir+'/saved-workspace.json','utf8'));
const bundle=structuredClone(saved.draft.bundle);
const key='course-contract.system.guidance';
const old='- assumptions[].source 仅 ai-inferred、project-default、user-reference、legacy-data；evidence[].source 仅 seed、reference、legacy-data、ai-inferred。两组来源不能混用；通用教学判断标 ai-inferred。';
const replacement=`- 来源字段分两组，逐条检查所属数组：
  assumptions[].source 只允许 ai-inferred、project-default、user-reference、legacy-data。
  evidence[].source 只允许 seed、reference、legacy-data、ai-inferred；这里绝对不允许 project-default 或 user-reference，不能把假设的来源值复制过来。seed 用于用户原句实际支持的契约规则，reference 用于用户提供资料实际支持的规则；你自行选择的通用教学策略、评估题型等规则应如实标 ai-inferred。若只因系统规定可选格式而自行选择题型，evidence.source 也不能写 project-default。没有真实依据就不要伪造 seed/reference，实际未知事实仍作为未知保留。`;
assert(bundle.texts[key].includes(old));
bundle.texts[key]=bundle.texts[key].replace(old,replacement)+'\n最后分别核对 assumptions[].source 和 evidence[].source，切勿使用同一组枚举检查两者。证据条目的 source 出现 project-default 或 user-reference 就尚未完成合法输出。';
const snapshot=createPromptSnapshot(bundle);
await writeFile(dir+'/first-candidate.json',JSON.stringify(saved.draft.bundle,null,2));
await writeFile(dir+'/bundle.json',JSON.stringify(bundle,null,2));
await writeFile(dir+'/workspace.json',JSON.stringify(saved,null,2));
await writeFile(dir+'/refinement.json',JSON.stringify({bundleHash:snapshot.bundleHash,changedParts:[key],reason:'actual first-sample evidence.2.source project-default schema failure',previousHash:saved.draft.bundleHash},null,2));
console.log(JSON.stringify({hash:snapshot.bundleHash,changedPart:key}));
