import {readFile,writeFile} from 'node:fs/promises';
const file='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/backend/staged/src/modules/prompts/prompt-flow-store.ts';
let text=await readFile(file,'utf8');
text=text.replace('import { join } from "node:path";','import { join,resolve } from "node:path";');
const coordination=`
// Shared across store instances, including the library's independent read-only store.
// A reader never observes this process's in-flight mutable ledger replacement.
const ledgerOperations=new Map<string,Promise<void>>();
async function withLedger<T>(file:string,action:()=>Promise<T>):Promise<T>{
 const absolute=resolve(file),key=process.platform==="win32"?absolute.toLowerCase():absolute;
 const previous=ledgerOperations.get(key)??Promise.resolve();
 const operation=previous.then(action,action),tail=operation.then(()=>{},()=>{});
 ledgerOperations.set(key,tail);
 try{return await operation;}finally{if(ledgerOperations.get(key)===tail)ledgerOperations.delete(key);}
}
`;
text=text.replace('export class PromptFlowStore {',coordination+'export class PromptFlowStore {');
text=text.replace(' async compact(id:string):Promise<{run:FlowRun;snapshot:FlowSnapshot}>{const stored=',' async compact(id:string):Promise<{run:FlowRun;snapshot:FlowSnapshot}>{return withLedger(join(this.dir(id),"run.json"),async()=>{const stored=');
text=text.replace(' return {run,snapshot:s};}',' return {run,snapshot:s};});}');
const prior=' async write(run:FlowRun):Promise<void>{await atomicPromptWrite(join(this.dir(run.flowId),"run.json"),{...run,ledgerHash:contentHash(run)});}';
if(!text.includes(prior))throw Error('Unexpected write implementation');
text=text.replace(prior,' async write(run:FlowRun):Promise<void>{const file=join(this.dir(run.flowId),"run.json");await withLedger(file,()=>atomicPromptWrite(file,{...run,ledgerHash:contentHash(run)}));}');
await writeFile(file,text);console.log('Prepared path-scoped ledger coordination');
