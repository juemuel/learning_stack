import {readFile,writeFile} from 'node:fs/promises';
const dir='D:/proj/learning_stack/docs/superpowers/progress/workbench-archive/backend/staged';
const edit=async(file,fn)=>{const path=dir+'/'+file;await writeFile(path,fn(await readFile(path,'utf8')));};
await edit('src/shared/workbench-library-contracts.ts',text=>text.replace(' publications:WorkbenchPublication[];issue:string|null;',' publications:WorkbenchPublication[];issue:string|null;\n archived?:boolean|null;archivedAt?:string|null;').replace('status?:FlowStatus;}','status?:FlowStatus;archive?:\'active\'|\'archived\'|\'all\';}').replace('export interface WorkbenchCourseOrigin','export interface WorkbenchArchiveResult {flowId:string;archived:boolean;archivedAt:string|null;}\nexport interface WorkbenchCourseOrigin'));
await edit('src/modules/prompts/workbench-library-service.ts',text=>{
 text='import {WorkbenchArchiveService} from \'./workbench-archive-service.js\';\n'+text;
 text=text.replace("status:z.enum(['queued','running','succeeded','failed','interrupted']).optional()","status:z.enum(['queued','running','succeeded','failed','interrupted']).optional(),archive:z.enum(['active','archived','all']).optional()");
 text=text.replace('export class WorkbenchLibraryService {','export class WorkbenchLibraryService {\n readonly archiveService:WorkbenchArchiveService;');
 text=text.replace("this.flows=options.flows??new PromptFlowStore(join(options.runtimeRoot,'prompt-workbench','flows'));","this.flows=options.flows??new PromptFlowStore(join(options.runtimeRoot,'prompt-workbench','flows'));\n  this.archiveService=new WorkbenchArchiveService(options.runtimeRoot,this.flows);");
 text=text.replace('const {limit=30,cursor,status}=parsed.data','const {limit=30,cursor,status,archive=\'active\'}=parsed.data');
 text=text.replace('contentHash({query,status:status??null})','contentHash({query,status:status??null,archive})');
 text=text.replace('   records.push(summary);',"   const archiveState=await this.archiveService.read(flowId);\n   summary={...summary,archived:archiveState.archived,archivedAt:archiveState.archivedAt};\n   if(archiveState.issue)summary.issue=[summary.issue,archiveState.issue].filter(Boolean).join('；');\n   records.push(summary);");
 text=text.replace('records.filter(r=>(!status||r.status===status)',"records.filter(r=>(r.archived===null||archive==='all'||(archive==='archived'?r.archived===true:r.archived===false))&&(!status||r.status===status)");
 return text;
});
await edit('src/modules/prompts/workbench-library-routes.ts',text=>{
 text="import {registerWorkbenchArchiveRoutes} from './workbench-archive-routes.js';\n"+text;
 text=text.replace("status:z.enum(['queued','running','succeeded','failed','interrupted']).optional()","status:z.enum(['queued','running','succeeded','failed','interrupted']).optional(),archive:z.enum(['active','archived','all']).optional()");
 return text.replace(' const prefix=\'/api/prompt-workbench\';',' await registerWorkbenchArchiveRoutes(app,service.archiveService);\n const prefix=\'/api/prompt-workbench\';');
});
await edit('tests/prompts/workbench-library.test.ts',text=>text.replace("'publications','issue'].sort()","'publications','issue','archived','archivedAt'].sort()"));
