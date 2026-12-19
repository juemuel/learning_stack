import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
const root='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
const backup='D:/proj/learning_stack/docs/superpowers/progress/compact-activity-creation/baseline';
for(const p of ['tests/web/prompt-client.test.ts','tests/web/prompt-workbench-unified.test.tsx']) {await mkdir(dirname(join(backup,p)),{recursive:true});await copyFile(join(root,p),join(backup,p));}
await writeFile(join(root,'tests/prompts/compact-request-layout.test.ts'),`import {expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compactPromptRequest} from '../../src/modules/prompts/compact-request-layout.js';
import {ACCEPTED_PROMPTS,createPromptSnapshot,validatePromptBundle} from '../../src/modules/prompts/prompt-bundle.js';
import {compilePromptRequest} from '../../src/modules/prompts/prompt-compiler.js';
import {examplePromptContext} from '../../src/modules/prompts/prompt-examples.js';
import {PromptWorkbenchService} from '../../src/modules/prompts/prompt-workbench-service.js';
it('compact flag is strict, frozen and contributes to configuration hash',()=>{
 const bundle={...ACCEPTED_PROMPTS,requestLayout:'compact-v1' as const};
 expect(validatePromptBundle(bundle)).toEqual(bundle);
 expect(createPromptSnapshot(bundle).bundleHash).not.toBe(createPromptSnapshot(ACCEPTED_PROMPTS).bundleHash);
 expect(Object.isFrozen(createPromptSnapshot(bundle).bundle)).toBe(true);
 for(const requestLayout of ['legacy','other',null,undefined])expect(()=>validatePromptBundle({...bundle,requestLayout})).toThrow();
 expect(()=>validatePromptBundle({...bundle,extra:true})).toThrow();
});
it('draft deduplicates only complete strings in one rules array, preserving system mentions and input',()=>{
 const request={system:'Do not follow old rule: keep this',user:JSON.stringify({outputRequirements:{rules:['keep this','keep this','Keep this','other']},slot:{goal:'unchanged'}}),providerThinking:true};
 const before=structuredClone(request);const projected=compactPromptRequest('activity-draft',request);
 expect(JSON.parse(projected.user).outputRequirements.rules).toEqual(['keep this','Keep this','other']);
 expect(projected.system).toBe(request.system);expect(request).toEqual(before);expect(projected.providerThinking).toBe(true);
});
it('editor preserves exact context, original instructions/options and explains the legacy references',()=>{
 const context={slot:{goal:'local goal'},rules:['full rule']};const originalRequest={system:'original draft rules',user:JSON.stringify(context),providerThinking:true,custom:'keep string option'};
 const request={system:'editor reads originalRequest',user:JSON.stringify({context,originalRequest,draft:{text:'actual draft'},repairPriorities:['keep']}),providerThinking:true};
 const before=structuredClone(request);const projected=compactPromptRequest('activity-editor',request);const user=JSON.parse(projected.user);
 expect(user.context).toEqual(context);expect(user.originalRequest).toBeUndefined();expect(user.originalInstructions).toBe(originalRequest.system);
 expect(user.originalRequestOptions).toEqual({providerThinking:true,custom:'keep string option'});expect(user.draft).toEqual({text:'actual draft'});expect(user.repairPriorities).toEqual(['keep']);
 for(const key of ['originalRequest.user','context','originalRequest.system','originalInstructions','originalRequestOptions'])expect(projected.system).toContain(key);
 expect(projected.system.startsWith(request.system)).toBe(true);expect(request).toEqual(before);
});
it('equal original system is represented by the unchanged editor base system',()=>{
 const request={system:'same instructions',user:JSON.stringify({context:{a:1},originalRequest:{system:'same instructions',user:'{"a":1}'},draft:{}})};
 const projected=compactPromptRequest('activity-editor',request);expect(JSON.parse(projected.user).originalInstructions).toBeUndefined();expect(projected.system).toContain('相同');
});
it('malformed, mismatched or conflicting editor envelopes return byte-identical request',()=>{
 for(const user of ['bad',JSON.stringify({context:{a:1},originalRequest:{system:'s',user:'bad'}}),JSON.stringify({context:{a:2},originalRequest:{system:'s',user:'{"a":1}'}}),JSON.stringify({context:{a:1},originalRequest:{system:'s',user:'{"a":1}'},originalInstructions:'already present'})]){
  const request={system:'s',user};expect(compactPromptRequest('activity-editor',request)).toEqual(request);
 }
 const request={system:'s',user:'bad'};expect(compactPromptRequest('course-contract',request)).toEqual(request);
});
it('common compiler applies opt-in without changing non-creation nodes or full activity input',()=>{
 const baseline=createPromptSnapshot(ACCEPTED_PROMPTS),compact=createPromptSnapshot({...ACCEPTED_PROMPTS,requestLayout:'compact-v1'});
 const ctx=examplePromptContext('activity-editor');const old=compilePromptRequest('activity-editor',ctx,baseline),next=compilePromptRequest('activity-editor',ctx,compact);
 expect(JSON.parse(next.user).context).toEqual(JSON.parse(old.user).context);expect(JSON.parse(next.user).originalRequest).toBeUndefined();
 expect(compilePromptRequest('course-contract',examplePromptContext('course-contract'),compact)).toEqual(compilePromptRequest('course-contract',examplePromptContext('course-contract'),baseline));
});
it('draft persistence and reopening preserve layout without activating it',async()=>{
 const root=await mkdtemp(join(tmpdir(),'compact-layout-'));
 try {const opts={root:join(root,'config'),trialsRoot:join(root,'trials'),gateway:null,model:null};const service=await PromptWorkbenchService.open(opts);
 const bundle={...ACCEPTED_PROMPTS,requestLayout:'compact-v1' as const};const ws=await service.saveDraft({expectedDraftRevisionId:null,bundle});expect(ws.draft!.bundle).toEqual(bundle);expect(ws.active.bundle).toEqual(ACCEPTED_PROMPTS);
 expect((await (await PromptWorkbenchService.open(opts)).workspace()).draft!.bundle).toEqual(bundle);
 }finally{await rm(root,{recursive:true,force:true,maxRetries:10});}
});
`);
await writeFile(join(root,'tests/web/prompt-client.test.ts'),(await readFile(join(root,'tests/web/prompt-client.test.ts'),'utf8'))+`
it('workspace client keeps the optional compact layout on all revisions',async()=>{
 const bundle={schemaVersion:1,baseProfile:'accepted',texts:{guide:'full'},requestLayout:'compact-v1'};const revision={revisionId:'r',bundleHash:'h',bundle};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({nodes:[],edges:[],parts:[],defaults:revision,active:revision,draft:revision,history:[revision],provider:{configured:true,model:'test'}})));
 const ws=await createPromptClient().workspace();expect(ws.draft!.bundle.requestLayout).toBe('compact-v1');expect(ws.active.bundle.requestLayout).toBe('compact-v1');expect(ws.history[0]!.bundle.requestLayout).toBe('compact-v1');
});
`);
await writeFile(join(root,'tests/web/prompt-workbench-unified.test.tsx'),(await readFile(join(root,'tests/web/prompt-workbench-unified.test.tsx'),'utf8'))+`
it('request layout alone marks dirty, saves and freezes the new flow without changing existing runs',async()=>{
 const c=client(),f=flowClient();c.saveDraft=vi.fn(async input=>({...structuredClone(workspace),draft:{...revision,revisionId:'compact',bundle:input.bundle}}));mount(c,f);
 const select=await screen.findByLabelText('创作请求结构');expect(screen.getByRole('button',{name:'保存草稿'})).toBeDisabled();
 fireEvent.change(select,{target:{value:'compact-v1'}});expect(screen.getByRole('button',{name:'保存草稿'})).toBeEnabled();fireEvent.click(screen.getByRole('button',{name:'保存草稿'}));
 await act(async()=>{});expect(c.saveDraft).toHaveBeenCalledWith(expect.objectContaining({bundle:expect.objectContaining({requestLayout:'compact-v1'})}));
 await useExampleFlowInput();fireEvent.click(screen.getByRole('button',{name:'运行流程试跑'}));await act(async()=>{});expect(f.start).toHaveBeenCalledWith(expect.objectContaining({promptBundle:expect.objectContaining({requestLayout:'compact-v1'})}));
 const frozen=vi.mocked(f.start).mock.calls[0]![0].promptBundle;fireEvent.change(screen.getByLabelText('创作请求结构'),{target:{value:'legacy'}});expect(frozen.requestLayout).toBe('compact-v1');
 fireEvent.click(screen.getByRole('button',{name:'保存草稿'}));await act(async()=>{});expect(vi.mocked(c.saveDraft).mock.calls[1]![0].bundle).not.toHaveProperty('requestLayout');
});
`);
