import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root = new URL('./', import.meta.url);
const id = 'flow-296e7ed7-758f-464c-9767-30c0e45ed00c';
const read = async name => JSON.parse(await fs.readFile(new URL(`${id}/${name}.json`, root),'utf8'));
const decoded = await read('decode-activity-editor');
const normalized = await read('activity-normalize');
const candidate = await read('candidate');
const original = decoded.output;
const raw = JSON.parse(decoded.input.raw);
assert.deepEqual(raw, original);
const expected = structuredClone(original);
for (const event of normalized.normalization) {
  const match = /^questions\[(\d+)\]\.knowledgePointIds\[(\d+)\]$/.exec(event.path);
  assert.ok(match);
  assert.equal(expected.questions[+match[1]].knowledgePointIds[+match[2]], event.from);
  assert.equal(event.to, 'kp-utf8-' + Buffer.from(event.from, 'utf8').toString('hex'));
  expected.questions[+match[1]].knowledgePointIds[+match[2]] = event.to;
}
assert.deepEqual(candidate.activityPayload, expected);
assert.equal(candidate.activityPayload.questions.length, 4);
assert.equal(candidate.publication.eligible, true);
assert.equal(candidate.validation.structural, 'passed');
assert.equal(candidate.validation.deterministic, 'passed');
const run = await read('run');
const result = {flowId:id,status:run.status,durationMilliseconds:run.durationMilliseconds,calls:run.actualAICalls,rawEqualsDecoded:true,onlyExactLabelChanges:true,normalization:normalized.normalization,questionCount:4,publicationEligible:true,source:candidate.source,outputHash:candidate.outputHash};
await fs.writeFile(new URL('amount-normalization-verification.json',root),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
