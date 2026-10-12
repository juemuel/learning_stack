import {afterEach,expect,it,vi} from 'vitest';
import {mkdtemp,readdir,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import Fastify from 'fastify';
import {contentHash} from '../../src/modules/prompts/prompt-bundle.js';
import {PromptFlowService} from '../../src/modules/prompts/prompt-flow-service.js';
import {PromptFlowStore} from '../../src/modules/prompts/prompt-flow-store.js';
import {WorkbenchLibraryService} from '../../src/modules/prompts/workbench-library-service.js';
import {WorkbenchCandidateService} from '../../src/modules/prompts/workbench-candidate-service.js';
import {registerWorkbenchLibraryRoutes} from '../../src/modules/prompts/workbench-library-routes.js';
import * as promptStore from '../../src/modules/prompts/prompt-store.js';
import {recordingFlowGateway,flowInput,waitForFlow} from './fixtures/prompt-flow-fixtures.js';
const roots:string[]=[];
afterEach(async()=>{vi.restoreAllMocks();await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true,maxRetries:10})));});
async function setup(){
 const root=await mkdtemp(join(tmpdir(),'archive-library-'));roots.push(root);const rec=recordingFlowGateway();
 const flows=await PromptFlowService.open({root:join(root,'prompt-workbench'),gateway:rec.gateway,model:'recorded'});
 const library=new WorkbenchLibraryService({runtimeRoot:root});
 const first=await flows.start(flowInput({contextSource:'custom',startContext:{courseId:'user-course',draftRevision:0,seed:{seed:'归档测试',references:[],source:'user'}}})),run=await waitForFlow(flows,first.flowId);
 return {root,rec,flows,library,run};
}
async function tree(root:string,prefix=''):Promise<Record<string,string>>{
 const out:Record<string,string>={};for(const entry of await readdir(join(root,prefix),{withFileTypes:true}).catch(()=>[])){
  const rel=join(prefix,entry.name);if(entry.isDirectory())Object.assign(out,await tree(root,rel));else out[rel]=contentHash((await readFile(join(root,rel))).toString('base64'));
 }return out;
}
const set=(library:WorkbenchLibraryService,id:string,archived:boolean)=>(library as any).archiveService.setArchived(id,{archived});
const archivePath=(root:string,id:string)=>join(root,'prompt-workbench','library-archive',id+'.json');
it('missing metadata is fully returned as active and GET creates no files',async()=>{
 const f=await setup(),before=await tree(f.root),calls=f.rec.nodes.length;
 expect((await f.library.list()).records[0]).toMatchObject({archived:false,archivedAt:null});
 expect((await f.library.list({archive:'archived'} as any)).records).toEqual([]);
 expect(await tree(f.root)).toEqual(before);expect(f.rec.nodes).toHaveLength(calls);
});
it('terminal archive/restore persists across new instances, retains true timestamp and alters only metadata',async()=>{
 const f=await setup(),before=await tree(f.root),calls=f.rec.nodes.length;
 const first=await set(f.library,f.run.flowId,true);expect(first).toEqual({flowId:f.run.flowId,archived:true,archivedAt:expect.any(String)});
 const file=archivePath(f.root,f.run.flowId),bytes=await readFile(file,'utf8');
 expect(await set(new WorkbenchLibraryService({runtimeRoot:f.root}),f.run.flowId,true)).toEqual(first);expect(await readFile(file,'utf8')).toBe(bytes);
 expect((await f.library.list()).records).toEqual([]);expect((await f.library.list({archive:'archived'} as any)).records[0]).toMatchObject(first);
 const reset=await set(f.library,f.run.flowId,false);expect(reset).toEqual({flowId:f.run.flowId,archived:false,archivedAt:null});
 expect(await set(f.library,f.run.flowId,false)).toEqual(reset);expect((await f.library.list()).records[0]).toMatchObject(reset);
 const after=await tree(f.root);delete after[join('prompt-workbench','library-archive',f.run.flowId+'.json')];expect(after).toEqual(before);expect(f.rec.nodes).toHaveLength(calls);
});
it.each(['queued','running'] as const)('rejects %s archive and restore using actual compact status',async status=>{
 const f=await setup(),store=new PromptFlowStore(join(f.root,'prompt-workbench','flows')),run=await f.flows.get(f.run.flowId);run.status=status;await store.write(run);
 const before=await tree(f.root);for(const archived of [true,false])await expect(set(f.library,run.flowId,archived)).rejects.toMatchObject({status:409,code:'FLOW_NOT_TERMINAL'});
 expect(await tree(f.root)).toEqual(before);
});
it('archive filtering precedes pagination and scope binds cursors',async()=>{
 const f=await setup(),ids=[f.run.flowId];
 for(let i=0;i<3;i++){const run=await f.flows.start(flowInput());ids.push((await waitForFlow(f.flows,run.flowId)).flowId);}
 await set(f.library,ids[0],true);await set(f.library,ids[2],true);
 const active=await f.library.list({limit:1});expect(active.nextCursor).not.toBeNull();
 const next=await f.library.list({limit:1,cursor:active.nextCursor!});expect(next.nextCursor).toBeNull();
 expect(new Set([...active.records,...next.records].map(r=>r.flowId))).toEqual(new Set([ids[1],ids[3]]));
 const archived=await f.library.list({archive:'archived',limit:1} as any);expect(archived.nextCursor).not.toBeNull();
 const archivedNext=await f.library.list({archive:'archived',limit:1,cursor:archived.nextCursor!} as any);
 expect(new Set([...archived.records,...archivedNext.records].map(r=>r.flowId))).toEqual(new Set([ids[0],ids[2]]));
 for(const archive of ['archived','all'])await expect(f.library.list({archive,cursor:active.nextCursor!} as any)).rejects.toMatchObject({status:400});
 expect((await f.library.list({archive:'all'} as any)).records).toHaveLength(4);
});
it.each(['{broken','null',JSON.stringify({schemaVersion:1,flowId:'wrong',archived:true,archivedAt:'2026-10-12T00:00:00.000Z'})])('corrupt metadata %s remains unknown and visible in every scope, rejecting all mutations',async raw=>{
 const f=await setup(),file=archivePath(f.root,f.run.flowId);await mkdir(join(file,'..'),{recursive:true});await writeFile(file,raw);const before=await tree(f.root);
 for(const archive of ['active','archived','all'])expect((await f.library.list({archive} as any)).records[0]).toMatchObject({flowId:f.run.flowId,archived:null,archivedAt:null,issue:expect.stringContaining('归档')});
 for(const archived of [true,false])await expect(set(f.library,f.run.flowId,archived)).rejects.toMatchObject({status:409,code:'ARCHIVE_RECOVERY_REQUIRED'});
 expect(await tree(f.root)).toEqual(before);
});
it('archive mutation refuses missing or corrupt flow instead of creating orphan metadata',async()=>{
 const f=await setup();await expect(set(f.library,'flow-00000000-0000-0000-0000-000000000000',true)).rejects.toMatchObject({status:404});
 await writeFile(join(f.root,'prompt-workbench','flows',f.run.flowId,'run.json'),'{broken');
 await expect(set(f.library,f.run.flowId,true)).rejects.toMatchObject({status:409});
 await expect(readFile(archivePath(f.root,f.run.flowId))).rejects.toMatchObject({code:'ENOENT'});
});
it('same normalized absolute metadata path coordinates reads and competing writes across instances',async()=>{
 const f=await setup(),second=new WorkbenchLibraryService({runtimeRoot:process.platform==='win32'?join(f.root,'.').toUpperCase():join(f.root,'.')});
 let enter!:()=>void,release!:()=>void;const entered=new Promise<void>(resolve=>{enter=resolve;}),blocked=new Promise<void>(resolve=>{release=resolve;});
 const actual=promptStore.atomicPromptWrite;let intercepted=false;
 vi.spyOn(promptStore,'atomicPromptWrite').mockImplementation(async(file,value)=>{
  if(file===archivePath(f.root,f.run.flowId)&&!intercepted){intercepted=true;enter();await blocked;}await actual(file,value);
 });
 const first=set(f.library,f.run.flowId,true);await entered;
 let readDone=false,writeDone=false;
 const read=(second as any).archiveService.read(f.run.flowId).then((v:any)=>{readDone=true;return v;});
 const restore=set(second,f.run.flowId,false).then((v:any)=>{writeDone=true;return v;});
 await new Promise<void>(resolve=>setImmediate(resolve));expect(readDone).toBe(false);expect(writeDone).toBe(false);
 release();await first;expect(await read).toMatchObject({archived:true});expect(await restore).toMatchObject({archived:false,archivedAt:null});
 expect((await f.library.list()).records[0].archived).toBe(false);
});
it('archive does not filter publication or trusted origin',async()=>{
 const f=await setup(),candidates=new WorkbenchCandidateService({runtimeRoot:f.root,flows:f.flows}),candidate=await candidates.candidate(f.run.flowId);
 const published=await candidates.publish(f.run.flowId,{clientRequestId:'archive-origin',title:'保留课程',expectedOutputHash:candidate.outputHash});
 const before=await f.library.publications(f.run.flowId),origin=await f.library.origin(published.courseId);
 await set(f.library,f.run.flowId,true);expect(await f.library.publications(f.run.flowId)).toEqual(before);expect(await f.library.origin(published.courseId)).toEqual(origin);
});
it('unreadable archive path and inconsistent boolean/timestamp metadata remain unknown without repair',async()=>{
 const f=await setup(),file=archivePath(f.root,f.run.flowId);await mkdir(file,{recursive:true});
 expect((await f.library.list()).records[0]).toMatchObject({archived:null,archivedAt:null});
 await expect(set(f.library,f.run.flowId,false)).rejects.toMatchObject({code:'ARCHIVE_RECOVERY_REQUIRED'});
 await rm(file,{recursive:true});
 for(const fields of [{archived:true,archivedAt:null},{archived:false,archivedAt:'2026-10-12T00:00:00.000Z'},{archived:true,archivedAt:'not-a-date'}]){
  await writeFile(file,JSON.stringify({schemaVersion:1,flowId:f.run.flowId,...fields}));
  expect((await f.library.list({archive:'archived'} as any)).records[0]).toMatchObject({archived:null,archivedAt:null});
  await expect(set(f.library,f.run.flowId,true)).rejects.toMatchObject({code:'ARCHIVE_RECOVERY_REQUIRED'});
 }
});
it('failed archive write reports unconfirmed state, changes no flow bytes, and permits the same-target operation',async()=>{
 const f=await setup(),before=await tree(f.root),app=Fastify();await registerWorkbenchLibraryRoutes(app,f.library);
 const writing=vi.spyOn(promptStore,'atomicPromptWrite').mockRejectedValueOnce(new Error('metadata write failure'));
 const url='/api/prompt-workbench/flows/'+f.run.flowId+'/archive';
 expect((await app.inject({method:'PUT',url,payload:{archived:true}})).json()).toMatchObject({code:'ARCHIVE_WRITE_FAILED'});
 expect(await tree(f.root)).toEqual(before);writing.mockRestore();
 expect((await app.inject({method:'PUT',url,payload:{archived:true}})).json()).toMatchObject({flowId:f.run.flowId,archived:true});
 await app.close();
});
it('PUT body/path and list scope are strict, returning only the archive DTO',async()=>{
 const f=await setup(),app=Fastify();await registerWorkbenchLibraryRoutes(app,f.library);
 const url='/api/prompt-workbench/flows/'+f.run.flowId+'/archive';
 for(const payload of [{},{archived:'true'},{archived:null},{archived:true,extra:true}])expect((await app.inject({method:'PUT',url,payload})).statusCode).toBe(400);
 for(const flowId of ['flow-invalid','..%2Fescape'])expect((await app.inject({method:'PUT',url:'/api/prompt-workbench/flows/'+flowId+'/archive',payload:{archived:true}})).statusCode).toBe(404);
 expect((await app.inject({url:'/api/prompt-workbench/flows?archive=other'})).statusCode).toBe(400);
 const result=await app.inject({method:'PUT',url,payload:{archived:true}});expect(result.statusCode).toBe(200);
 expect(Object.keys(result.json()).sort()).toEqual(['flowId','archived','archivedAt'].sort());
 expect((await app.inject({url:'/api/prompt-workbench/flows?archive=archived'})).json().records[0].archived).toBe(true);
 await app.close();
});
