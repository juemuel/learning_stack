import {it,expect,vi} from 'vitest';
import {mkdtemp,readdir,readFile,writeFile,mkdir,rm,copyFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import Fastify from 'fastify';
import {PromptFlowService} from '../../src/modules/prompts/prompt-flow-service.js';
import {PromptFlowStore} from '../../src/modules/prompts/prompt-flow-store.js';
import {WorkbenchCandidateService} from '../../src/modules/prompts/workbench-candidate-service.js';
import {AdaptiveStore} from '../../src/modules/adaptive/adaptive-store.js';
import {contentHash} from '../../src/modules/prompts/prompt-bundle.js';
import {flowInput,recordingFlowGateway,waitForFlow} from './fixtures/prompt-flow-fixtures.js';
vi.mock('node:fs/promises',{spy:true});

async function setup(){
 const root=await mkdtemp(join(tmpdir(),'workbench-library-')),recording=recordingFlowGateway();
 const flows=await PromptFlowService.open({root:join(root,'prompt-workbench'),gateway:recording.gateway,model:'test'});
 const candidates=new WorkbenchCandidateService({runtimeRoot:root,flows});
 const {WorkbenchLibraryService}=await import('../../src/modules/prompts/workbench-library-service.js');
 const library=new WorkbenchLibraryService({runtimeRoot:root,candidates:candidates.store});
 return {root,recording,flows,candidates,library};
}
async function full(f:Awaited<ReturnType<typeof setup>>,seed='学习生活中的分类'){
 const run=await f.flows.start(flowInput({contextSource:'custom',startContext:{courseId:'user-course',draftRevision:0,seed:{seed,references:[],source:'user'}}}));
 expect((await waitForFlow(f.flows,run.flowId)).status).toBe('succeeded');return run;
}
async function tree(root:string):Promise<Record<string,string>>{
 const out:Record<string,string>={};
 async function scan(dir:string){for(const entry of await readdir(dir,{withFileTypes:true})){const file=join(dir,entry.name);if(entry.isDirectory())await scan(file);else out[file.slice(root.length)]=contentHash(await readFile(file,'utf8'));}}
 await scan(root);return out;
}

it('paginates stable time/id order, filters all records before slicing, and binds strict cursors to filters',async()=>{
 const f=await setup(),a=await full(f,'分类'),b=await full(f,'厨房分类'),c=await full(f,'旅行');
 const store=new PromptFlowStore(join(f.root,'prompt-workbench','flows'));
 for(const run of [a,b,c]){const r=await f.flows.get(run.flowId);r.startedAt='2026-10-12T00:00:00.000Z';await store.write(r);}
 const expected=[a.flowId,b.flowId,c.flowId].sort().reverse();
 const first=await f.library.list({limit:1});expect(first.records.map(r=>r.flowId)).toEqual(expected.slice(0,1));
 const second=await f.library.list({limit:1,cursor:first.nextCursor!});
 const third=await f.library.list({limit:1,cursor:second.nextCursor!});
 expect([...first.records,...second.records,...third.records].map(r=>r.flowId)).toEqual(expected);expect(third.nextCursor).toBeNull();
 expect((await f.library.list({query:'厨房',status:'succeeded',limit:1})).records.map(r=>r.flowId)).toEqual([b.flowId]);
 await expect(f.library.list({cursor:'not-a-cursor'})).rejects.toMatchObject({status:400});
 await expect(f.library.list({cursor:first.nextCursor!,query:'different'})).rejects.toMatchObject({status:400});
 await expect(f.library.list({limit:101})).rejects.toMatchObject({status:400});
});

it('isolates corrupt ledger/snapshot and ignores unrelated directories without reading step artifacts',async()=>{
 const f=await setup(),a=await full(f),b=await full(f),c=await full(f);
 const root=join(f.root,'prompt-workbench','flows');
 await writeFile(join(root,b.flowId,'run.json'),'{invalid');
 await writeFile(join(root,c.flowId,'snapshot.json'),'{}');
 await mkdir(join(root,'flow-not-valid'));await mkdir(join(root,'.temporary'));
 const read=vi.spyOn(PromptFlowStore.prototype,'readDetail').mockRejectedValue(new Error('must not load detail'));
 const page=await f.library.list();expect(page.records).toHaveLength(3);
 expect(page.records.find(r=>r.flowId===a.flowId)?.status).toBe('succeeded');
 for(const id of [b.flowId,c.flowId])expect(page.records.find(r=>r.flowId===id)).toMatchObject({status:'unavailable',issue:expect.any(String)});
 expect(read).not.toHaveBeenCalled();
 await expect(f.flows.get(a.flowId)).rejects.toThrow('must not load detail');
});

it('compact reads remain valid during the detail-before-ledger execution boundary',async()=>{
 const f=await setup(),run=await full(f),store=new PromptFlowStore(join(f.root,'prompt-workbench','flows'));
 const old=await f.flows.get(run.flowId),step=old.steps[0],detail=await f.flows.step(run.flowId,step.stepId);
 old.status='running';await store.write(old);
 detail.outputHash=contentHash({new:'uncommitted detail'});detail.output={new:'uncommitted detail'};await store.writeDetail(detail);
 await expect(f.flows.get(run.flowId)).rejects.toMatchObject({code:'RECOVERY_REQUIRED'});
 expect((await f.library.list()).records[0]).toMatchObject({status:'running',issue:null,actualAICalls:5});
});

it('retains multiple completed publications, keeps pending unconfirmed, verifies missing targets and trusted course origin',async()=>{
 const f=await setup(),run=await full(f),candidate=await f.candidates.candidate(run.flowId);
 const input={title:'分类课程',expectedOutputHash:candidate.outputHash};
 const one=await f.candidates.publish(run.flowId,{...input,clientRequestId:'one'}),two=await f.candidates.publish(run.flowId,{...input,clientRequestId:'two'});
 const pending=new WorkbenchCandidateService({runtimeRoot:f.root,flows:f.flows,crashPoint:()=>{throw Error('pending');}});
 await expect(pending.publish(run.flowId,{...input,clientRequestId:'pending'})).rejects.toThrow();
 const before=await tree(f.root),calls=f.recording.nodes.length;
 const {publications,issues}=await f.library.publications(run.flowId);expect(issues).toEqual([]);
 expect(publications).toHaveLength(3);
 expect(publications.filter(p=>p.state==='completed').map(p=>p.availability)).toEqual(['available','available']);
 expect(publications.find(p=>p.state==='pending')).toMatchObject({result:null,availability:'unknown'});
 expect(await f.library.origin(one.courseId)).toEqual({courseId:one.courseId,flowId:run.flowId,title:'分类课程'});
 expect(await f.library.origin('external-course')).toBeNull();
 expect((await f.library.list()).records[0].publications).toHaveLength(3);
 expect(f.recording.nodes).toHaveLength(calls);expect(await tree(f.root)).toEqual(before);
 const adaptive=new AdaptiveStore(f.root),formalRun=await adaptive.readRun(one.runId),session=await adaptive.readSession(formalRun!.sessionId);
 await adaptive.saveSession({...session!,startedAt:new Date().toISOString()});
 expect((await f.library.publications(run.flowId)).publications.find(p=>p.result?.courseId===one.courseId)?.availability).toBe('available');
 expect(await f.library.origin(one.courseId)).toEqual({courseId:one.courseId,flowId:run.flowId,title:'分类课程'});
 await rm(join(f.root,'syllabus',two.courseId),{recursive:true});
 expect((await f.library.publications(run.flowId)).publications.find(p=>p.result?.courseId===two.courseId)?.availability).toBe('missing');
 expect(await f.library.origin(two.courseId)).toBeNull();
});

it('corrupt publication does not hide healthy publications or produce an origin',async()=>{
 const f=await setup(),run=await full(f),candidate=await f.candidates.candidate(run.flowId);
 const result=await f.candidates.publish(run.flowId,{clientRequestId:'corrupt',title:'课程',expectedOutputHash:candidate.outputHash});
 const healthy=await f.candidates.publish(run.flowId,{clientRequestId:'healthy',title:'可用课程',expectedOutputHash:candidate.outputHash});
 const file=join(f.candidates.store.root,'reservations',contentHash('corrupt')+'.json');
 const record=JSON.parse(await readFile(file,'utf8'));record.data.title='tampered';await writeFile(file,JSON.stringify(record));
 const summary=(await f.library.list()).records[0];expect(summary.issue).toContain('发布凭据');expect(summary.publications).toHaveLength(1);expect(summary.publications[0].result?.courseId).toBe(healthy.courseId);
 expect(await f.library.origin(result.courseId)).toBeNull();
 const detail=await f.library.publications(run.flowId);expect(detail.issues).toContain('发布凭据校验失败；部分关联不可确认');expect(detail.publications[0].result?.courseId).toBe(healthy.courseId);
});

it('GET routes expose only DTOs and reject invalid query/cursor while leaving disk and AI untouched',async()=>{
 const f=await setup(),run=await full(f),app=Fastify();
 const {registerWorkbenchLibraryRoutes}=await import('../../src/modules/prompts/workbench-library-routes.js');await registerWorkbenchLibraryRoutes(app,f.library);
 const before=await tree(f.root),calls=f.recording.nodes.length;
 const list=await app.inject({url:'/api/prompt-workbench/flows'});expect(list.statusCode).toBe(200);
 expect(Object.keys(list.json().records[0]).sort()).toEqual(['flowId','title','startedAt','status','flowKind','startNodeId','actualAICalls','source','publications','issue','archived','archivedAt'].sort());
 expect(list.body).not.toMatch(/rawResponse|generationResponseRaw|clientRequestId|promptBundle|keyHash|requestHash|activityPayload/);
 expect((await app.inject({url:'/api/prompt-workbench/flows/'+run.flowId+'/publications'})).json()).toEqual({publications:[],issues:[]});
 expect((await app.inject({url:'/api/prompt-workbench/courses/external-course/origin?flowId='+run.flowId})).json()).toEqual({origin:null});
 for(const query of ['limit=0','limit=101','cursor=x','status=unavailable','limit=1.5'])expect((await app.inject({url:'/api/prompt-workbench/flows?'+query})).statusCode).toBe(400);
 expect((await app.inject({url:'/api/prompt-workbench/flows/flow-invalid/publications'})).statusCode).toBe(404);
 expect(await tree(f.root)).toEqual(before);expect(f.recording.nodes).toHaveLength(calls);await app.close();
});

it('summarizes frozen source title independently of generated course and exposes no full source',async()=>{
 const f=await setup(),first=await full(f),candidate=await f.candidates.candidate(first.flowId);
 const published=await f.candidates.publish(first.flowId,{clientRequestId:'source',title:'来源课程',expectedOutputHash:candidate.outputHash});
 const frozen=await f.candidates.freeze({courseId:published.courseId,blueprintId:published.blueprintId});
 const run=await f.flows.start(flowInput({flowKind:'adaptive-activity',startNodeId:'activity-plan',contextSource:'custom',startContext:frozen.startContext,sourceRef:frozen.sourceRef}));
 await waitForFlow(f.flows,run.flowId);
 expect((await f.library.list()).records.find(r=>r.flowId===run.flowId)?.source).toEqual({courseId:published.courseId,title:'来源课程',blueprintId:published.blueprintId});
});

it('defaults to 30 records, caps pages at 100, and preserves null timestamps across cursor boundaries',async()=>{
 const f=await setup(),first=await full(f),root=join(f.root,'prompt-workbench','flows'),store=new PromptFlowStore(root);
 const original=await f.flows.get(first.flowId),ids=[first.flowId];
 for(let i=0;i<104;i++){
  const flowId='flow-'+randomUUID(),run=structuredClone(original);run.flowId=flowId;run.startedAt=null;
  for(const step of run.steps)step.stepId=step.stepId.replace(first.flowId,flowId);
  await mkdir(join(root,flowId));await copyFile(join(root,first.flowId,'snapshot.json'),join(root,flowId,'snapshot.json'));await store.write(run);ids.push(flowId);
 }
 const defaultPage=await f.library.list();expect(defaultPage.records).toHaveLength(30);
 const firstPage=await f.library.list({limit:100}),last=await f.library.list({limit:100,cursor:firstPage.nextCursor!});
 expect(firstPage.records[0].flowId).toBe(first.flowId);expect(last.records).toHaveLength(5);expect(last.nextCursor).toBeNull();
 expect(new Set([...firstPage.records,...last.records].map(r=>r.flowId))).toEqual(new Set(ids));
 expect(firstPage.records.every(r=>r.status==='succeeded')).toBe(true);
});

it('does not offer an available link for missing or corrupted formal content or forged provenance',async()=>{
 const f=await setup(),run=await full(f),candidate=await f.candidates.candidate(run.flowId);
 const result=await f.candidates.publish(run.flowId,{clientRequestId:'content-integrity',title:'课程',expectedOutputHash:candidate.outputHash});
 const activity=join(f.root,'adaptive',result.courseId,result.syllabusRevisionId,result.blueprintId,result.runId,'activities',result.activitySnapshotId);
 const content=join(activity,'content.json'),original=await readFile(content);
 await rm(content);
 expect((await f.library.publications(run.flowId)).publications[0].availability).toBe('missing');expect(await f.library.origin(result.courseId)).toBeNull();
 await writeFile(content,'{}');expect((await f.library.publications(run.flowId)).publications[0].availability).toBe('unknown');
 await writeFile(content,original);
 const file=join(f.root,'syllabus',result.courseId,'workbench-provenance.json'),provenance=JSON.parse(await readFile(file,'utf8'));
 provenance.flowId='flow-'+randomUUID();await writeFile(file,JSON.stringify(provenance));
 expect((await f.library.publications(run.flowId)).publications[0].availability).toBe('unknown');expect(await f.library.origin(result.courseId)).toBeNull();
});

it('unreadable publication JSON is explicit without poisoning other valid list rows',async()=>{
 const f=await setup(),run=await full(f),candidate=await f.candidates.candidate(run.flowId);
 const result=await f.candidates.publish(run.flowId,{clientRequestId:'valid-row',title:'有效课程',expectedOutputHash:candidate.outputHash});
 await writeFile(join(f.candidates.store.root,'reservations','f'.repeat(64)+'.json'),'{bad');
 const row=(await f.library.list()).records[0];expect(row.status).toBe('succeeded');expect(row.issue).toContain('发布凭据');
 expect(row.publications[0].result?.courseId).toBe(result.courseId);expect(row.publications[0].availability).toBe('available');
 const response=await f.library.publications(run.flowId);expect(response.publications).toHaveLength(1);expect(response.issues).toContain('发布凭据校验失败；部分关联不可确认');
});

it('coordinates ledger replacement with compact readers from a separate store instance',async()=>{
 const f=await setup(),run=await full(f),root=join(f.root,'prompt-workbench','flows'),writer=new PromptFlowStore(root),reader=new PromptFlowStore(root);
 const latest=await f.flows.get(run.flowId);latest.revision++;
 const actualFS=await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises'),mockedFS=await import('node:fs/promises');
 const target=join(root,run.flowId,'run.json');let release!:()=>void,reached!:()=>void;
 const barrier=new Promise<void>(r=>release=r),started=new Promise<void>(r=>reached=r);
 vi.mocked(mockedFS.rename).mockImplementation(async(from,to)=>{if(String(to)===target){await actualFS.unlink(target);reached();await barrier;}return actualFS.rename(from,to);});
 const writing=writer.write(latest);await started;
 let settled=false;const reading=reader.compact(run.flowId).then(value=>{settled=true;return {value};},error=>{settled=true;return {error};});
 try{await new Promise(r=>setTimeout(r,10));expect(settled).toBe(false);}finally{release();await writing;}
 const result=await reading;expect(result).toHaveProperty('value.run.revision',latest.revision);
});

it('matches the complete published payload and provenance rather than only content checksums',async()=>{
 const f=await setup(),run=await full(f),candidate=await f.candidates.candidate(run.flowId);
 const result=await f.candidates.publish(run.flowId,{clientRequestId:'manifest-fields',title:'课程',expectedOutputHash:candidate.outputHash});
 const activity=join(f.root,'adaptive',result.courseId,result.syllabusRevisionId,result.blueprintId,result.runId,'activities',result.activitySnapshotId),manifestFile=join(activity,'manifest.json');
 const original=JSON.parse(await readFile(manifestFile,'utf8'));await writeFile(manifestFile,JSON.stringify({...original,teachingSummary:'altered summary'}));
 expect((await f.library.list()).records[0].publications[0].availability).toBe('unknown');expect(await f.library.origin(result.courseId)).toBeNull();
 await writeFile(manifestFile,JSON.stringify(original));
 const provenanceFile=join(f.root,'syllabus',result.courseId,'workbench-provenance.json'),provenance=JSON.parse(await readFile(provenanceFile,'utf8'));
 provenance.originalContextHash='0'.repeat(64);await writeFile(provenanceFile,JSON.stringify(provenance));
 expect((await f.library.list()).records[0].publications[0].availability).toBe('unknown');expect(await f.library.origin(result.courseId)).toBeNull();
});
