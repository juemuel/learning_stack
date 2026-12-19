import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PromptWorkbenchService } from "../../src/modules/prompts/prompt-workbench-service.js";
import { PromptStore } from "../../src/modules/prompts/prompt-store.js";
import { ACCEPTED_PROMPTS, DEVELOPMENT_PROMPTS, createPromptSnapshot } from "../../src/modules/prompts/prompt-bundle.js";
import { AiAnswerJudge } from "../../src/modules/learning/answer-judge.js";
const roots:string[]=[];afterEach(async()=>{vi.restoreAllMocks();await Promise.all(roots.splice(0).map(root=>rm(root,{recursive:true,force:true,maxRetries:10})));});
async function service(gateway:any=null){const root=await mkdtemp(join(tmpdir(),"prompt-config-tests-"));roots.push(root);const source=await PromptWorkbenchService.open({root:join(root,"prompt-config"),trialsRoot:join(root,"trials"),gateway,model:gateway?"test-model":null});return {root,source};}
it("empty workspace uses accepted defaults with no files or AI writes",async()=>{const {root,source}=await service();const ws=await source.workspace();expect(ws.active.bundle).toEqual(ACCEPTED_PROMPTS);expect(ws.draft).toBeNull();expect(ws.nodes).toHaveLength(9);expect(await readdir(root)).toEqual([]);});
it("draft concurrent optimistic updates allow one winner and activation persists separately",async()=>{
 const {root,source}=await service();const before=await source.workspace();const bundle=structuredClone(before.active.bundle);bundle.texts["answer-judge.system.guidance"]+=" changed";
 const results=await Promise.allSettled([source.saveDraft({expectedDraftRevisionId:null,bundle}),source.saveDraft({expectedDraftRevisionId:null,bundle})]);expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
 const ws=await source.workspace();expect(ws.active).toEqual(before.active);expect(ws.draft!.bundle).toEqual(bundle);
 await expect(source.activate({expectedDraftRevisionId:before.active.revisionId,expectedActiveRevisionId:before.active.revisionId})).rejects.toMatchObject({status:409});
 const enabled=await source.activate({expectedDraftRevisionId:ws.draft!.revisionId,expectedActiveRevisionId:ws.active.revisionId});expect(source.capture()).toEqual(enabled.active);
 const reopened=await PromptWorkbenchService.open({root:join(root,"prompt-config"),trialsRoot:join(root,"trials"),gateway:null,model:null});expect((await reopened.workspace()).active).toEqual(enabled.active);
});
it("restore known builtins and history creates draft without activating and guards readonly profile",async()=>{
 const {source}=await service();let ws=await source.restore({expectedDraftRevisionId:null,revisionId:"builtin-development"});expect(ws.draft!.bundle).toEqual(DEVELOPMENT_PROMPTS);expect(ws.active.bundle).toEqual(ACCEPTED_PROMPTS);expect(ws.parts.some(p=>p.key==="shared.teaching-style.guidance")).toBe(true);
 await expect(source.saveDraft({expectedDraftRevisionId:ws.draft!.revisionId,bundle:ACCEPTED_PROMPTS})).rejects.toMatchObject({status:400});
 ws=await source.restore({expectedDraftRevisionId:ws.draft!.revisionId,revisionId:"builtin-default"});expect(ws.draft!.bundle).toEqual(ACCEPTED_PROMPTS);await expect(source.restore({expectedDraftRevisionId:ws.draft!.revisionId,revisionId:"../../escape"})).rejects.toMatchObject({status:404});
});
it("failed atomic pointer persistence leaves synchronous active cache and saved pointer intact",async()=>{
 const {source}=await service();const old=source.capture();const bundle=structuredClone(old.bundle);bundle.texts["answer-judge.system.guidance"]+=" draft";const ws=await source.saveDraft({expectedDraftRevisionId:null,bundle});
 vi.spyOn(PromptStore.prototype,"writePointer").mockRejectedValue(new Error("disk failed"));await expect(source.activate({expectedDraftRevisionId:ws.draft!.revisionId,expectedActiveRevisionId:old.revisionId})).rejects.toThrow("disk failed");expect(source.capture()).toEqual(old);
});
it("provenance is durable before gateway and judge record contains only hashes/identity",async()=>{
 const {root,source}=await service();let calls=0;const judge=new AiAnswerJudge({complete:async()=>{calls++;const files=await readdir(join(root,"prompt-config","uses"));expect(files).toHaveLength(1);const text=await readFile(join(root,"prompt-config","uses",files[0]!),"utf8");expect(text).not.toContain("SECRET-STUDENT");expect(text).not.toContain("SECRET-ANSWER");expect(text).toContain("answer-judge");return '{"verdict":"correct","feedback":"ok"}';}},source);
 await judge.judge({prompt:"SECRET-QUESTION",answer:"SECRET-STUDENT",acceptedValues:["SECRET-ANSWER"]});expect(calls).toBe(1);
 vi.spyOn(PromptStore.prototype,"recordUse").mockRejectedValue(new Error("record fault"));await expect(judge.judge({prompt:"p",answer:"a",acceptedValues:["a"]})).rejects.toThrow("record fault");expect(calls).toBe(1);
});
it("tampered immutable revision is rejected on reopen instead of silently falling back",async()=>{
 const {root,source}=await service();const ws=await source.saveDraft({expectedDraftRevisionId:null,bundle:ACCEPTED_PROMPTS});const file=join(root,"prompt-config","revisions",ws.draft!.revisionId+".json");const stored=JSON.parse(await readFile(file,"utf8"));stored.bundle.texts["answer-judge.system.guidance"]+=" corrupt";await writeFile(file,JSON.stringify(stored));await expect(PromptWorkbenchService.open({root:join(root,"prompt-config"),trialsRoot:join(root,"trials"),gateway:null,model:null})).rejects.toThrow();
});
import * as fsPromises from "node:fs/promises";
vi.mock("node:fs/promises",async()=>{const actual=await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");return {...actual,writeFile:vi.fn(actual.writeFile)};});
it("partial immutable revision failure never exposes a final file and can retry the same bundle",async()=>{
 const {root,source}=await service();const snapshot=createPromptSnapshot(ACCEPTED_PROMPTS);const actual=await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
 vi.spyOn(fsPromises,"writeFile").mockImplementationOnce(async(file:any)=>{await actual.writeFile(file,"{","utf8");throw new Error("partial write fault");});
 await expect(source.saveDraft({expectedDraftRevisionId:null,bundle:ACCEPTED_PROMPTS})).rejects.toThrow("partial write fault");expect(await readdir(join(root,"prompt-config","revisions"))).not.toContain(snapshot.revisionId+".json");
 expect((await source.saveDraft({expectedDraftRevisionId:null,bundle:ACCEPTED_PROMPTS})).draft!.bundle).toEqual(ACCEPTED_PROMPTS);
});
it("workspace/history cannot observe partial revision during a concurrent save",async()=>{
 const {source}=await service();const actual=await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");let ready:()=>void=()=>{};let release:()=>void=()=>{};const started=new Promise<void>(r=>ready=r);const blocked=new Promise<void>(r=>release=r);
 vi.spyOn(fsPromises,"writeFile").mockImplementationOnce(async(file:any,data:any)=>{await actual.writeFile(file,"{","utf8");ready();await blocked;await actual.writeFile(file,data,"utf8");});
 const saving=source.saveDraft({expectedDraftRevisionId:null,bundle:ACCEPTED_PROMPTS});await started;let error:unknown;try{await source.workspace();}catch(e){error=e;}finally{release();}await saving;expect(error).toBeUndefined();
});
it("immutable revision concurrent publishes retain complete first committed bytes and timestamp",async()=>{
 const {root,source}=await service();const snapshot=source.capture();const store=new PromptStore(join(root,"prompt-config"),join(root,"trials"));await store.writeRevision(snapshot);const file=join(root,"prompt-config","revisions",snapshot.revisionId+".json");const before=await readFile(file,"utf8");await Promise.all(Array.from({length:6},()=>store.writeRevision(snapshot)));expect(await readFile(file,"utf8")).toBe(before);expect(JSON.parse(before).createdAt).toEqual(expect.any(String));
});
