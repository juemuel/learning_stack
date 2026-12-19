import { pathToFileURL } from 'node:url';
const compiled = 'C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/dist/server/';
const bundle = await import(pathToFileURL(compiled + 'modules/prompts/prompt-bundle.js').href);
const compiler = await import(pathToFileURL(compiled + 'modules/prompts/prompt-compiler.js').href);
const examples = await import(pathToFileURL(compiled + 'modules/prompts/prompt-examples.js').href);
const contracts = await import(pathToFileURL(compiled + 'shared/prompt-contracts.js').href);
const snapshot = bundle.createPromptSnapshot(bundle.ACCEPTED_PROMPTS);
const nodes = contracts.PROMPT_NODE_IDS.map(id => {
 const request = compiler.compilePromptRequest(id, examples.examplePromptContext(id, snapshot), snapshot);
 if (!request.system || !request.user) throw new Error('Empty request for ' + id);
 return { nodeId: id, systemCharacters: request.system.length, userCharacters: request.user.length };
});
console.log(JSON.stringify({ probe: 'compiled JSON defaults from another cwd', cwd: process.cwd(), baseProfile: snapshot.bundle.baseProfile, bundleHash: snapshot.bundleHash, nodes }, null, 2));
