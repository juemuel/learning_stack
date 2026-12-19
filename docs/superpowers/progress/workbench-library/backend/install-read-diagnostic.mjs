import {readFile,writeFile,unlink} from 'node:fs/promises';
const app='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/backend';
const setup=app+'/tests/prompts/workbench-library-read-diagnostic.setup.ts';
const config=app+'/vitest.workbench-read-diagnostic.config.ts';
if(process.argv[2]==='remove'){await unlink(setup);await unlink(config);console.log('Removed diagnostic files');}
else{
 let text=await readFile(evidence+'/read-diagnostic-prefix.txt','utf8');
 const position=text.indexOf('vi.mocked(mockedFS.rename)');
 text="import {vi,beforeEach} from 'vitest';\nimport {randomUUID} from 'node:crypto';\n"+text.slice(0,position)+'beforeEach(()=>{\n'+text.slice(position)+'\n});\n';
 await writeFile(setup,text);
 await writeFile(config,"import {defineConfig} from 'vitest/config';\nexport default defineConfig({test:{environment:'node',restoreMocks:true,clearMocks:true,pool:'threads',setupFiles:['./tests/prompts/workbench-library-read-diagnostic.setup.ts']}});\n");
 console.log('Installed worker-wide test-only filesystem diagnostics');
}
