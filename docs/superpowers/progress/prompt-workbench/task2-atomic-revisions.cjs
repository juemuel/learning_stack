const fs=require('fs');let p='src/modules/prompts/prompt-store.ts';let s=fs.readFileSync(p,'utf8');s=s.replace('readdir, unlink','readdir, unlink, link').replace('baseProfile:"accepted",builtin:true','baseProfile:"accepted" as const,builtin:true').replace('baseProfile:"development",builtin:true','baseProfile:"development" as const,builtin:true');const start=s.indexOf(' async writeRevision('),end=s.indexOf(' async history()',start);s=s.slice(0,start)+` async writeRevision(snapshot:PromptSnapshot):Promise<void>{
  await mkdir(join(this.root,"revisions"),{recursive:true});
  const file=join(this.root,"revisions",snapshot.revisionId+".json");
  const temp=file+"."+randomUUID()+".tmp";
  try {
   await writeFile(temp,JSON.stringify({...snapshot,createdAt:new Date().toISOString()},null,2)+"\\n",{encoding:"utf8",flag:"wx"});
   // Same-directory hard link atomically publishes complete bytes exclusively;
   // unlike rename-overwrite it preserves an existing immutable revision's timestamp.
   try { await link(temp,file); }
   catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;await this.readRevision(snapshot.revisionId);}
  } finally { await unlink(temp).catch(()=>{}); }
 }
`+s.slice(end);fs.writeFileSync(p,s);
p='src/modules/prompts/prompt-routes.ts';s=fs.readFileSync(p,'utf8').replace('{error:error.code,message:error.message}','{code:error.code,message:error.message}');fs.writeFileSync(p,s);
