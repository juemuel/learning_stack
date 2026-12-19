import {readFile,writeFile} from 'node:fs/promises';
const p='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/web/pages/PromptWorkbenchPage.tsx';
let s=await readFile(p,'utf8');s=s.replace('JSON.stringify([bundle.baseProfile, Object.keys','JSON.stringify([bundle.baseProfile, bundle.requestLayout ?? "legacy", Object.keys');
const anchor='<details className="prompt-config-more"><summary>更多操作</summary><div className="prompt-config-more-content">';
if(!s.includes(anchor))throw new Error('missing UI anchor');
s=s.replace(anchor,anchor+`
        <label>创作请求结构<select value={working.requestLayout ?? "legacy"} disabled={busy} onChange={event => { const next=structuredClone(working); if(event.target.value === "compact-v1")next.requestLayout="compact-v1";else delete next.requestLayout;setWorking(next);setPreview(null); }}><option value="legacy">原始兼容</option><option value="compact-v1">精简去重</option></select></label>`);await writeFile(p,s);
