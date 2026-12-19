import { readFile, writeFile, mkdir, readdir, appendFile } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { AIAdaptiveGenerator } from '../src/modules/adaptive/ai-adaptive-generator.js';
import { validateActivity } from '../src/modules/adaptive/adaptive-quality-gate.js';
import { HttpAIGateway, aiGatewayConfigFromEnv, type AIGatewayRequest } from '../src/modules/ai/ai-gateway.js';
import { loadDotEnvFile } from '../src/server/config.js';
import type { ActivityContext } from '../src/modules/adaptive/adaptive-generator.js';

const inputPath = resolve(process.argv[2] ?? '');
const output = resolve(process.argv[3] ?? '');
if (!process.argv[2] || !process.argv[3]) throw new Error('Usage: sample-style <frozen-input.json> <fresh-output-directory>');
function within(root: string, target: string): boolean {
  const part = relative(resolve(root), target);
  return part.length > 0 && part !== '..' && !part.startsWith('..\\') && !part.startsWith('../') && !isAbsolute(part);
}
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(appRoot, '../..');
if (inputPath !== resolve(repoRoot, 'docs/superpowers/progress/lifelike-teaching-style/public-demo-input.json')) throw new Error('Only the original public demo fixture is permitted; formal inputs are forbidden');
if (!within(join(repoRoot, 'docs/superpowers/progress/lifelike-teaching-style'), output)) throw new Error('Output must be an isolated evidence subdirectory');
await mkdir(output, { recursive: true });
if ((await readdir(output)).length) throw new Error('Output directory must be fresh; do not overwrite evidence');
const originalInput = await readFile(inputPath, 'utf8');
const context = JSON.parse(originalInput).context as ActivityContext;
if (!context?.slot || context.slot.order !== 0 || context.history.length || context.evidence.length) throw new Error('This bounded experiment requires the actual first activity with no invented learner evidence');
await writeFile(join(output, 'frozen-input.json'), originalInput);
loadDotEnvFile(resolve(appRoot, '.env'));
const configured = aiGatewayConfigFromEnv(process.env);
if (!configured) throw new Error('Real provider missing');
const gateway = new HttpAIGateway({ ...configured, timeoutMs: 360000 });
let calls = 0;
const capture = { async complete(request: AIGatewayRequest) {
  if (++calls > 3) throw new Error('Bounded generation call limit exceeded');
  const stem = 'request-' + calls;
  const start = Date.now();
  await writeFile(join(output, stem + '.input.json'), JSON.stringify(request, null, 2));
  try {
    const raw = await gateway.complete(request);
    await writeFile(join(output, stem + '.raw.txt'), raw);
    const fact = { call: calls, received: true, milliseconds: Date.now() - start, responseBytes: Buffer.byteLength(raw) };
    await appendFile(join(output, 'calls.jsonl'), JSON.stringify(fact) + '\n');
    console.log(JSON.stringify(fact));
    return raw;
  } catch (error) {
    const fact = { call: calls, received: false, milliseconds: Date.now() - start, reason: error instanceof Error ? error.message : String(error) };
    await appendFile(join(output, 'calls.jsonl'), JSON.stringify(fact) + '\n');
    throw error;
  }
}};
await writeFile(join(output, 'metadata.json'), JSON.stringify({ model: configured.model, inputSha256: createHash('sha256').update(originalInput).digest('hex'), actualCourseId: context.identity.courseId, actualSlotId: context.slot.slotId, source: 'wholly original public math demo, not formal CFA input; production AIAdaptiveGenerator and HttpAIGateway; isolated and not learner evidence' }, null, 2));
try {
  const generator = new AIAdaptiveGenerator(capture,
    async (raw, metadata) => {
      await writeFile(join(output, `phase-${metadata?.phase ?? 'unknown'}.raw.txt`), raw);
      await appendFile(join(output, 'capture-metadata.jsonl'), JSON.stringify(metadata) + '\n');
    },
    async changes => { await appendFile(join(output, 'normalizations.jsonl'), JSON.stringify(changes) + '\n'); });
  const result = await generator.generateActivity(context);
  await writeFile(join(output, 'generated.json'), JSON.stringify(result, null, 2));
  const gate = await validateActivity(context, result, { published: [] });
  await writeFile(join(output, 'gate.json'), JSON.stringify(gate, null, 2));
  console.log(JSON.stringify({ calls, structuralGate: gate.ok, semantic: gate.ok ? gate.semantic : 'failed' }));
  if (!gate.ok) process.exitCode = 1;
} catch (error) {
  await writeFile(join(output, 'failure.json'), JSON.stringify({ calls, error: error instanceof Error ? error.message : String(error) }, null, 2));
  throw error;
}
