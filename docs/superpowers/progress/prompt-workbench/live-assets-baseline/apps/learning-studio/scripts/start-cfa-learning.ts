import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { aiGatewayConfigFromEnv } from '../src/modules/ai/ai-gateway.js';
import { FileCourseCatalog } from '../src/modules/catalog/file-course-catalog.js';
import { verifyLegacyAdaptiveImport } from '../src/modules/syllabus/legacy-adaptive-import.js';
import { buildServer } from '../src/server/app.js';
import { loadDotEnvFile } from '../src/server/config.js';
export function validateRealGenerationEnvironment(env: Record<string, string|undefined>) {
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('LEARNING_STUDIO_') &&
      /GENERATOR|JUDGE/.test(key) &&
      value?.trim().toLowerCase() === 'fake')throw new Error('Formal learning service cannot use fake generation');
  }
  const config = aiGatewayConfigFromEnv(env);
  if (!config)throw new Error('Real AI provider must be configured before starting');
  return config;
}
async function main() {
  const [dataRoot,
  runtimeRoot,
  courseId,
  envFile,
  portText] = process.argv.slice(2);
  if (!dataRoot ||
    !runtimeRoot ||
    !courseId ||
    !envFile)throw new Error('Usage: start-cfa-learning <dataRoot> <runtimeRoot> <courseId> <envFile> [port]');
  const port = Number(portText ?? 4450);
  if (!Number.isInteger(port) ||
    port<1 ||
    port>65535)throw new Error('Invalid port');
  await verifyLegacyAdaptiveImport({
    dataRoot,
    runtimeRoot,
    courseId
  });
  loadDotEnvFile(envFile);
  validateRealGenerationEnvironment(process.env);
  const app = await buildServer({
    catalog: new FileCourseCatalog(resolve(dataRoot)),
    runtimeRoot: resolve(runtimeRoot),
    webRoot: resolve('dist/web')
  });
  const base = await app.listen({
    host:'127.0.0.1',
    port
  });
  console.log(JSON.stringify({
    base,
    courseUrl:`${base}/learn/courses/${courseId}`,
    realProviderConfigured: true,
    fakeGenerators: false,
    existingStartupRecoverySchedulesCurrentVersion: true
  }));
  process.on('SIGINT', async() => {
    await app.close();
process.exit(0);
  });
  process.on('SIGTERM', async() => {
    await app.close();
process.exit(0);
  });
}
if (process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href)await main();
