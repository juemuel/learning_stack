import {readFile,writeFile} from 'node:fs/promises';
const dir='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/mechanical-kp-implementation/staged/src/modules/adaptive';
const update=async(file,transform)=>{const path=dir+'/'+file;await writeFile(path,transform(await readFile(path,'utf8')));};
await update('adaptive-generator.ts',text=>{
 const before='export type AdaptiveNormalizationChange = { path: string; from: "missing"; to: false };';
 if(!text.includes(before))throw new Error('Missing normalization type anchor');
 return text.replace(before,'export type AdaptiveNormalizationChange = { path: string; from: "missing"; to: false } | { path: string; from: string; to: string };');
});
await update('ai-adaptive-generator.ts',text=>{
 text='import { encodeKnowledgePointTag } from "./knowledge-point-tag-codec.js";\n'+text;
 const start=text.indexOf('/** Compile only safe omitted grading metadata;'),end=text.indexOf('\nexport class AIAdaptiveGenerator',start);
 if(start<0||end<0)throw new Error('Missing normalizer anchor');
 const replacement=`/** Compile only mechanical metadata; content, question identities and grading answers remain untouched. */
export function normalizeActivityOutput(output: unknown): { payload: unknown; changes: AdaptiveNormalizationChange[] } {
  if (!output || typeof output !== "object" || Array.isArray(output)) return { payload: output, changes: [] };
  const object = output as Record<string, unknown>;
  if (!Array.isArray(object.questions)) return { payload: output, changes: [] };
  if (object.questions.length > 500) throw new Error("questions: more than 500 questions");
  const owners = new Map<string, string>();
  const tags = new Map<number, Array<{ original: string; encoded: string }>>();
  // Reserve all unchanged legal IDs before accepting any encoded tag, regardless of question order.
  for (const [index, question] of object.questions.entries()) {
    if (!question || typeof question !== "object" || Array.isArray(question)) continue;
    const ids = (question as Record<string, unknown>).knowledgePointIds;
    const path = \`questions[\${index}].knowledgePointIds\`;
    if (!Array.isArray(ids) || ids.length > 100) throw new Error(path + ": invalid knowledge-point tag array");
    tags.set(index, ids.map((value: unknown, tagIndex: number) => {
      const encoded = encodeKnowledgePointTag(value, \`\${path}[\${tagIndex}]\`);
      const original = value as string;
      if (encoded === original) owners.set(original, original);
      return { original, encoded };
    }));
  }
  const changes: AdaptiveNormalizationChange[] = [];
  const record = (change: AdaptiveNormalizationChange): void => {
    if (changes.length >= 500) throw new Error(change.path + ": more than 500 normalization changes");
    changes.push(change);
  };
  const questions = object.questions.map((question: unknown, index) => {
    if (!question || typeof question !== "object" || Array.isArray(question)) return question;
    const fields = question as Record<string, unknown>;
    let next = fields;
    const ids = tags.get(index)!.map(({ original, encoded }, tagIndex) => {
      if (original === encoded) return original;
      const path = \`questions[\${index}].knowledgePointIds[\${tagIndex}]\`;
      const owner = owners.get(encoded);
      if (owner !== undefined && owner !== original) throw new Error(path + ": knowledge-point tag collision");
      owners.set(encoded, original);
      record({ path, from: original, to: encoded });
      return encoded;
    });
    if (ids.some((value, tagIndex) => value !== tags.get(index)![tagIndex]!.original)) next = { ...next, knowledgePointIds: ids };
    if (fields.type === "short-answer" && !Object.hasOwn(fields, "aiEnhanceFeedback")) {
      record({ path: \`questions[\${index}].aiEnhanceFeedback\`, from: "missing", to: false });
      next = { ...next, aiEnhanceFeedback: false };
    }
    return next;
  });
  return { payload: changes.length ? { ...object, questions } : output, changes };
}
`;
 return text.slice(0,start)+replacement+text.slice(end);
});
await update('adaptive-store.ts',text=>{
 text='import { encodeKnowledgePointTag } from "./knowledge-point-tag-codec.js";\n'+text;
 const before='  if (changes.length > 500 || changes.some(change => !/^questions\\[\\d+\\]\\.aiEnhanceFeedback$/.test(change.path) || change.from !== "missing" || change.to !== false)) throw new Error("invalid normalization changes");';
 if(!text.includes(before))throw new Error('Missing audit allowlist anchor');
 const after=`  const validChange = (change: AdaptiveNormalizationChange): boolean => {
   if (!change || typeof change !== "object" || Object.keys(change).length !== 3 || typeof change.path !== "string") return false;
   const flag = /^questions\\[(0|[1-9]\\d{0,2})\\]\\.aiEnhanceFeedback$/.exec(change.path);
   if (flag) return Number(flag[1]) < 500 && change.from === "missing" && change.to === false;
   const tag = /^questions\\[(0|[1-9]\\d{0,2})\\]\\.knowledgePointIds\\[(0|[1-9]\\d?)\\]$/.exec(change.path);
   if (!tag || Number(tag[1]) >= 500 || typeof change.from !== "string" || typeof change.to !== "string" || change.from === change.to) return false;
   try { return encodeKnowledgePointTag(change.from, change.path) === change.to; } catch { return false; }
  };
  if (!Array.isArray(changes) || changes.length > 500 || changes.some(change => !validChange(change))) throw new Error("invalid normalization changes");`;
 text=text.replace(before,after);
 const version='JSON.stringify({ ruleVersion: "adaptive-short-answer-no-ai-default-v1", changes }, null, 2)';
 if(!text.includes(version))throw new Error('Missing audit version anchor');
 return text.replace(version,'JSON.stringify({ ruleVersion: changes.some(change => typeof change.to === "string") ? "adaptive-mechanical-metadata-v2" : "adaptive-short-answer-no-ai-default-v1", changes }, null, 2)');
});
