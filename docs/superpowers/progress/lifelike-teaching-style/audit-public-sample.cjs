const fs = require('node:fs');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const sample = process.argv[2] || 'public-sample-01';
if (!['public-sample-01', 'public-sample-02', 'public-sample-03'].includes(sample)) throw new Error('Only these isolated public samples may be audited');
const p = 'D:/proj/learning_stack/docs/superpowers/progress/lifelike-teaching-style/' + sample + '/';
const parse = text => JSON.parse(text.trim().replace(/^```json\s*/, '').replace(/```$/, '').trim());
const generated = JSON.parse(fs.readFileSync(p + 'generated.json', 'utf8'));
const raw = parse(fs.readFileSync(p + 'request-2.raw.txt', 'utf8'));
const metadata = fs.readFileSync(p + 'capture-metadata.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
const stages = metadata.map((item, index) => {
 const request = JSON.parse(fs.readFileSync(p + 'request-' + (index + 1) + '.input.json', 'utf8'));
 return { phase: item.phase, requestHashMatches: crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex') === item.requestHash,
  phaseRawEqualsRequestRaw: fs.readFileSync(p + 'phase-' + item.phase + '.raw.txt').equals(fs.readFileSync(p + 'request-' + (index + 1) + '.raw.txt')) };
});
const report = { generatedEqualsActualFinal: isDeepStrictEqual(generated, raw), stages, normalizationPresent: fs.existsSync(p + 'normalizations.jsonl'), callCount: metadata.length, scope: 'Public sample only, not formal course or learner evidence' };
fs.writeFileSync(p + 'independent-provenance-check.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
