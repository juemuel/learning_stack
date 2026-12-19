import {writeFile} from 'node:fs/promises';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course';
const response=await fetch('http://127.0.0.1:4450/api/prompt-workbench');
if(!response.ok)throw Error(`Workspace GET ${response.status}`);
const workspace=await response.json();
const active=workspace.active.bundle.texts;
const draft=workspace.draft.bundle.texts;
const changed=Object.keys({...active,...draft}).filter(key=>active[key]!==draft[key]);
const expected=['course-contract.system.guidance','course-outline.system.guidance','activity-plan.system.guidance','activity-draft.system.guidance','activity-editor.system.guidance'];
const checks={
 activeAcceptedUnchanged:workspace.active.bundleHash==='a8e58378066564619be3217d7c165c6d22d357e249db4d159b7dff1323bbf0a8',
 onlyExpectedGuidanceChanged:changed.every(key=>expected.includes(key))&&expected.every(key=>changed.includes(key)),
 providerConfigured:workspace.provider.configured===true,
};
const result={capturedAt:new Date().toISOString(),activeHash:workspace.active.bundleHash,draftHash:workspace.draft.bundleHash,changedKeys:changed,checks,ok:Object.values(checks).every(Boolean)};
await writeFile(`${root}/final-workspace-audit.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
