const fs = require('node:fs');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const sample = process.argv[2] || 'formal-cfa-01';
if (!['formal-cfa-01', 'formal-cfa-02'].includes(sample)) throw new Error('Only reviewed isolated formal diagnostic directories are allowed');
const p = 'D:/proj/learning_stack/docs/superpowers/progress/lifelike-teaching-style/' + sample + '/';
const originalRun = 'D:/proj/learning_stack/.learning-studio/cfa-adaptive/adaptive/cfa--level-1/syl-00b188c8058340e3/v2/run-afce7e7ad2ee4728/';
const parse = text => JSON.parse(text.trim().replace(/^```json\s*/, '').replace(/```$/, '').trim());
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const frozenBytes = fs.readFileSync(p + 'frozen-input.json');
const frozen = JSON.parse(frozenBytes.toString('utf8'));
const originalFrozen = JSON.parse(fs.readFileSync(originalRun + 'inputs/adapt-job-7b78ea18965144cb.json', 'utf8'));
const manifest = JSON.parse(fs.readFileSync(originalRun + 'activities/act-snap-f2453ed4f4464aa5/manifest.json', 'utf8'));
const generated = JSON.parse(fs.readFileSync(p + 'generated.json', 'utf8'));
const raw = parse(fs.readFileSync(p + 'request-2.raw.txt', 'utf8'));
const metadata = fs.readFileSync(p + 'capture-metadata.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
const sampleMetadata = JSON.parse(fs.readFileSync(p + 'metadata.json', 'utf8'));
const stages = metadata.map((item, index) => {
 const request = JSON.parse(fs.readFileSync(p + 'request-' + (index + 1) + '.input.json', 'utf8'));
 return { phase: item.phase, requestHashMatches: hash(JSON.stringify(request)) === item.requestHash,
  phaseRawEqualsRequestRaw: fs.readFileSync(p + 'phase-' + item.phase + '.raw.txt').equals(fs.readFileSync(p + 'request-' + (index + 1) + '.raw.txt')) };
});
const normalizationPresent = fs.existsSync(p + 'normalizations.jsonl');
let normalized = structuredClone(raw);
const normalizations = normalizationPresent ? fs.readFileSync(p + 'normalizations.jsonl', 'utf8').trim().split('\n').map(JSON.parse).flat() : [];
for (const change of normalizations) {
 const found = /^questions\[(\d+)\]\.aiEnhanceFeedback$/.exec(change.path);
 if (!found || change.from !== 'missing' || change.to !== false) throw new Error('Unapproved normalization');
 const q = normalized.questions[Number(found[1])];
 if (q.type !== 'short-answer' || Object.hasOwn(q, 'aiEnhanceFeedback')) throw new Error('Normalization precondition failed');
 q.aiEnhanceFeedback = false;
}
const report = { generatedEqualsActualFinal: isDeepStrictEqual(generated, raw), generatedEqualsDocumentedNormalization: isDeepStrictEqual(generated, normalized),
 sameFormalFrozenInput: isDeepStrictEqual(frozen, originalFrozen), frozenMetadataByteHashMatches: hash(frozenBytes) === sampleMetadata.inputSha256,
 originalManifestCanonicalInputHashMatches: hash(JSON.stringify(frozen)) === manifest.provenance.inputHash,
 emptyLearnerEvidence: frozen.context.history.length === 0 && frozen.context.evidence.length === 0 && frozen.context.evidenceState === 'unknown',
 activityIdMatchesFrozenSlot: generated.activity.id === frozen.context.slot.slotId,
 coverageMatchesFrozenSlot: isDeepStrictEqual(generated.coveredGoals, frozen.context.slot.requiredCoverage), stages, normalizationPresent, normalizations, callCount: metadata.length,
 scope: 'Authorized real diagnostic of the same formal CFA v2 slot0 frozen input; isolated, not published and no learner answers submitted' };
fs.writeFileSync(p + 'independent-provenance-check.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
