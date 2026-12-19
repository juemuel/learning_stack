/** Existing real-sample viewer: no seed, provider, fake generation, or new AI requests. */
import { readFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { relative, resolve, isAbsolute, basename } from 'node:path';
import { buildServer } from '../src/server/app.js';
const metadataDirectory = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Pass the completed sampling metadata directory');
const metadata = JSON.parse(await readFile(resolve(metadataDirectory, 'metadata.json'), 'utf8'));
if (typeof metadata.runtimeRoot !== 'string') throw new Error('Missing real sampling runtime');
const runtimeRoot = await realpath(metadata.runtimeRoot);
const temporaryRoot = await realpath(tmpdir());
const withinTemporaryRoot = relative(temporaryRoot, runtimeRoot);
if (!withinTemporaryRoot || withinTemporaryRoot.startsWith('..') || isAbsolute(withinTemporaryRoot) || !basename(runtimeRoot).startsWith('adaptive-real-quality-')) throw new Error('Viewer only accepts the isolated temporary real-sampling runtime');
const app = await buildServer({
  catalog: { scan: async () => ({ courses: [], warnings: [], scannedAt: new Date().toISOString() }), getCourse: async () => null, getLegacyAsset: async () => null },
  runtimeRoot, webRoot: resolve('dist/web'),
  contractGenerator: null, outlineGenerator: null, versionGenerator: null,
  adaptiveGenerator: null, answerJudge: null
});
const base = await app.listen({ host: '127.0.0.1', port: Number(process.argv[3] ?? 4425) });
console.log(JSON.stringify({ base, metadataDirectory, runtimeRoot, source: 'existing immutable real AI snapshots', generationProviders: 'disabled explicitly, not fake', additionalAIRequests: 0 }));
process.on('SIGINT', async () => { await app.close(); process.exit(0); });
process.on('SIGTERM', async () => { await app.close(); process.exit(0); });
