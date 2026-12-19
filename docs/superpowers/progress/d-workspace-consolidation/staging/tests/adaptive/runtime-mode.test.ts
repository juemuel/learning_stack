import Fastify from "fastify";
import { registerSyllabusRoutes } from "../../src/modules/syllabus/syllabus-routes.js";
import { createHash } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { runtimeModeOf } from "../../src/shared/adaptive-contracts.js";
import { activateBodySchema } from "../../src/modules/syllabus/syllabus-schema.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
const roots:string[]=[];
afterEach(async()=>{await Promise.all(roots.map(root=>rm(root,{recursive:true,force:true})));roots.length=0;});
async function setup(){
 const root=await mkdtemp(join(tmpdir(),"runtime-mode-"));roots.push(root);
 const store=new SyllabusStore(join(root,"syllabus"),join(root,"versions"));
 const events=new EventLog(join(root,"events.jsonl"));
 const service=new SyllabusService({store,events,lock:new CourseLock(),contractStore:new ContractStore(store.syllabusRoot),contractGenerator:null,generator:new FakeOutlineGenerator(),quarantineRoot:join(root,"quarantine")});
 const generated=await service.generateOutline({userBrief:"Learn compound interest"},"generate");
 return {root,store,events,service,courseId:generated.courseId,generated};
}
it("missing_mode_uses_legacy without rewriting historical bytes and replays historical hash",async()=>{
 const {store,events,service,courseId,generated}=await setup();
 const body={expectedCurrentSyllabusRevisionId:null,expectedDraftRevision:0};
 const requestHash=createHash("sha256").update(JSON.stringify({courseId,body})).digest("hex");
 const content={description:generated.draft.description,userBrief:"Learn compound interest",teachingNorms:generated.draft.teachingNorms,versionBlueprints:generated.draft.versionBlueprints};
 const event=await events.appendStarted({courseId,key:"historical",action:"syllabus-activate",requestHash,targetSyllabusRevisionId:"syl-old"});
 const activation={eventId:event.id,key:event.key,requestHash,targetSyllabusRevisionId:"syl-old"};
 await store.writeRevisionPackage(courseId,"rev-1",content,activation,null,"Old");
 await store.writeCurrentPointer(courseId,{syllabusRevisionId:"syl-old",revisionNumber:1,activation});
 await events.appendTerminal(event,"completed",{syllabusRevisionId:"syl-old",revisionNumber:1});
 const file=join(store.syllabusRoot,courseId,"rev-1","content.json");
 const before=await readFile(file,"utf8");
 expect(runtimeModeOf((await store.readRevision(courseId,"rev-1"))!.content)).toBe("version-snapshot");
 expect((await service.activate(courseId,{...body,runtimeMode:"version-snapshot"},"historical")).overview.current!.runtimeMode).toBe("version-snapshot");
 expect(await readFile(file,"utf8")).toBe(before);
 await expect(service.activate(courseId,{...body,runtimeMode:"adaptive-activity"},"historical")).rejects.toMatchObject({status:409});
});
it("activation_freezes_mode_and_replay and rejects changed mode",async()=>{
 const {service,store,courseId}=await setup();
 const body={expectedCurrentSyllabusRevisionId:null,expectedDraftRevision:0,runtimeMode:"adaptive-activity" as const};
 const result=await service.activate(courseId,body,"activate");
 expect(result.overview.current!.runtimeMode).toBe("adaptive-activity");
 expect(result.overview.current!.content.runtimeMode).toBe("adaptive-activity");
 expect((await service.activate(courseId,body,"activate")).overview.current!.syllabusRevisionId).toBe(result.overview.current!.syllabusRevisionId);
 await expect(service.activate(courseId,{...body,runtimeMode:"version-snapshot"},"activate")).rejects.toMatchObject({status:409,code:"IDEMPOTENCY_KEY_REUSED"});
 await expect(service.activate(courseId,{...body,runtimeMode:"version-snapshot"},"new-key")).rejects.toMatchObject({status:409,code:"SYLLABUS_LOCKED"});
 expect(await store.listRevisions(courseId)).toEqual(["rev-1"]);
});
it("new omitted mode canonicalizes to explicit legacy and activation body is strict",async()=>{
 const {service,courseId}=await setup();
 const body={expectedCurrentSyllabusRevisionId:null,expectedDraftRevision:0};
 expect((await service.activate(courseId,body,"activate")).overview.current!.content.runtimeMode).toBe("version-snapshot");
 expect((await service.activate(courseId,{...body,runtimeMode:"version-snapshot"},"activate")).overview.current!.runtimeMode).toBe("version-snapshot");
 expect(activateBodySchema.safeParse({...body,runtimeMode:"unknown"}).success).toBe(false);
 expect(activateBodySchema.safeParse({...body,unknown:true}).success).toBe(false);
});

it("started activation identity rejects changed mode before any recovery mutation",async()=>{
 const {service,events,courseId}=await setup();
 const body={expectedCurrentSyllabusRevisionId:null,expectedDraftRevision:0,runtimeMode:"adaptive-activity" as const};
 const requestHash=createHash("sha256").update(JSON.stringify({courseId,body})).digest("hex");
 await events.appendStarted({courseId,key:"started",action:"syllabus-activate",requestHash,targetSyllabusRevisionId:"syl-pending"});
 await expect(service.activate(courseId,{...body,runtimeMode:"version-snapshot"},"started")).rejects.toMatchObject({status:409,code:"IDEMPOTENCY_KEY_REUSED"});
 expect(await events.latestTerminal("started")).toBeNull();
});

it("HTTP activation forwards the selected mode and rejects unknown modes and fields",async()=>{
 const {service,courseId}=await setup();
 const app=Fastify();await registerSyllabusRoutes(app,service);
 try {
  const url="/api/authoring/courses/"+courseId+"/syllabus/activate";
  const body={expectedCurrentSyllabusRevisionId:null,expectedDraftRevision:0};
  for (const payload of [{...body,runtimeMode:"unknown"},{...body,extra:true}]) {
   expect((await app.inject({method:"POST",url,headers:{"idempotency-key":"http-mode"},payload})).statusCode).toBe(400);
  }
  const first=await app.inject({method:"POST",url,headers:{"idempotency-key":"http-mode"},payload:{...body,runtimeMode:"adaptive-activity"}});
  expect(first.statusCode).toBe(200);
  expect(first.json().overview.current.runtimeMode).toBe("adaptive-activity");
  expect(first.json().overview.current.content.runtimeMode).toBe("adaptive-activity");
  const replay=await app.inject({method:"POST",url,headers:{"idempotency-key":"http-mode"},payload:{...body,runtimeMode:"version-snapshot"}});
  expect(replay.statusCode).toBe(409);
 } finally { await app.close(); }
});
it("committed adaptive activation recovers its frozen mode and replays the same revision",async()=>{
 const {service,store,events,courseId,generated}=await setup();
 const body={expectedCurrentSyllabusRevisionId:null,expectedDraftRevision:0,runtimeMode:"adaptive-activity" as const};
 const requestHash=createHash("sha256").update(JSON.stringify({courseId,body})).digest("hex");
 const event=await events.appendStarted({courseId,key:"crash",action:"syllabus-activate",requestHash,targetSyllabusRevisionId:"syl-recovered"});
 const activation={eventId:event.id,key:event.key,requestHash,targetSyllabusRevisionId:"syl-recovered"};
 await store.writeRevisionPackage(courseId,"rev-1",{runtimeMode:"adaptive-activity",description:generated.draft.description,userBrief:"Learn compound interest",teachingNorms:generated.draft.teachingNorms,versionBlueprints:generated.draft.versionBlueprints},activation,null,"Recovered");
 await store.writeCurrentPointer(courseId,{syllabusRevisionId:"syl-recovered",revisionNumber:1,activation});
 await service.startupRecovery();
 const replay=await service.activate(courseId,body,"crash");
 expect(replay.overview.current).toMatchObject({syllabusRevisionId:"syl-recovered",runtimeMode:"adaptive-activity",content:{runtimeMode:"adaptive-activity"}});
 expect(await store.listRevisions(courseId)).toEqual(["rev-1"]);
});
