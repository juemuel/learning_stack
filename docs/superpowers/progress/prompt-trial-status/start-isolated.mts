import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { buildServer } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/server/app.js';
import { FileCourseCatalog } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/catalog/file-course-catalog.js';
import { loadDotEnvFile } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/server/config.js';
import type { AIGatewayRequest } from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/ai/ai-gateway.js';
const mode = process.argv[2];
if (!['recording', 'real'].includes(mode)) throw new Error('Expected explicit isolated mode');
const root = resolve('D:/proj/learning_stack/.learning-studio/prompt-trial-status-acceptance-' + mode);
await mkdir(root, { recursive: true });
const requests: AIGatewayRequest[] = [];
const gateway = { complete: async (request: AIGatewayRequest) => {
  requests.push(structuredClone(request));
  await new Promise(resolve => setTimeout(resolve, 12000));
  if (request.system.includes('[DEMO_REQUEST_FAILURE]')) throw new Error('隔离状态测试：模型暂时不可用');
  if (request.system.includes('[DEMO_INVALID_FORMAT]')) return '这是隔离接口的格式错误示例，不是 JSON。';
  return JSON.stringify({ verdict: 'correct', feedback: '这是隔离界面测试的固定响应，仅用于验证试跑功能。' });
} };
if (mode === 'real') loadDotEnvFile('D:/proj/learning_stack/apps/learning-studio/.env');
const app = await buildServer({
  catalog: new FileCourseCatalog('D:/proj/learning_stack/data'), runtimeRoot: root,
  webRoot: 'D:/proj/learning_stack/docs/superpowers/progress/prompt-trial-status/isolated-web',
  contractGenerator: null, outlineGenerator: null, versionGenerator: null, adaptiveGenerator: null, answerJudge: null,
  ...(mode === 'recording' ? { promptTrialGateway: gateway, promptTrialModel: 'recording-ui-acceptance' } : {})
});
if (mode === 'recording') app.get('/api/acceptance/gateway-count', async () => ({ count: requests.length }));
const address = await app.listen({ host: '127.0.0.1', port: mode === 'recording' ? 4451 : 4452 });
console.log(JSON.stringify({ address, mode, runtimeRoot: root, courseGeneratorsDisabled: true }));
process.on('SIGTERM', async () => { await app.close(); process.exit(0); });
process.on('SIGINT', async () => { await app.close(); process.exit(0); });

