import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, it, vi } from 'vitest';
import { SyllabusStore } from '../../src/modules/syllabus/syllabus-store.js';
import { LearningStore } from '../../src/modules/learning/learning-store.js';
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const importer = await import('../../src/modules/syllabus/additional-legacy-adaptive-import.js').catch(() => null);
const roots: string[] = [];
afterAll(async () => { for (const root of roots) { if (!resolve(root).startsWith(resolve(tmpdir()) + '\\')) throw new Error('unsafe cleanup'); await rm(root, { recursive: true, force: true }); } });
async function fixture() {
 const root = await mkdtemp(join(tmpdir(), 'metaphysics-import-')); roots.push(root);
 const docs = join(root, 'data', 'chinese-metaphysics', 'docs'); await mkdir(docs, {recursive: true});
 for (const file of ['course-state.json', 'v1_summary.md', 'v1_summary.html', 'v1_learn.md', 'v1_learn.html', 'progress.html']) await writeFile(join(docs, file), await readFile(join(repositoryRoot, 'data/chinese-metaphysics/docs', file)));
 await writeFile(join(root,'data','chinese-metaphysics','README.md'),await readFile(join(repositoryRoot, 'data/chinese-metaphysics/README.md')));
 const runtimeRoot = join(root, 'runtime'); await mkdir(join(runtimeRoot, 'syllabus', 'cfa--level-1'), {recursive: true});
 await writeFile(join(runtimeRoot, 'syllabus', 'cfa--level-1', 'sentinel.json'), 'existing CFA package');
 await writeFile(join(runtimeRoot, 'legacy-adaptive-import.json'), 'existing CFA report');
 await mkdir(join(runtimeRoot, 'authoring'), {recursive: true});
 const prefix = JSON.stringify({id:'before',key:'other',courseId:'cfa--level-1',action:'syllabus-activate',phase:'completed',requestHash:'other',at:'2026-10-09T00:00:00.000Z'})+'\n';
 await writeFile(join(runtimeRoot, 'authoring', 'events.jsonl'), prefix);
 return {dataRoot: join(root,'data'),runtimeRoot,courseId:'chinese-metaphysics',docs,prefix};
}
async function tree(root: string): Promise<Record<string,string>> { const result: Record<string,string> = {}; async function walk(dir:string) { for(const entry of await readdir(dir,{withFileTypes:true})) { const path=join(dir,entry.name); if(entry.isDirectory()) await walk(path); else result[path]= (await readFile(path)).toString('base64'); } } await walk(root); return result; }
it('provides a bounded importer for an additional course in shared runtime', () => { expect(typeof importer?.importAdditionalLegacyAdaptiveCourse).toBe('function'); });
it('preserves CFA bytes, appends standard events, imports exact twelve routes and only historical completion', async () => {
 const f=await fixture(); const state=JSON.parse(await readFile(join(f.docs,'course-state.json'),'utf8'));
 const sourceBefore=await tree(f.dataRoot);
 const report=await importer!.importAdditionalLegacyAdaptiveCourse(f);
 expect(await tree(f.dataRoot)).toEqual(sourceBefore);
 expect(report.blueprintIds).toEqual(['v1','v2','v3','v4','v5','v6','v7','v8','v9','v10','v11','v12']);
 expect(report.completedBlueprintIds).toEqual(['v1']);
 const progress=JSON.parse(await readFile(join(f.runtimeRoot,'learning','progress','chinese-metaphysics.json'),'utf8'));
 expect(progress.completedAt).toEqual({v1:'2026-06-17'}); expect(progress).not.toHaveProperty('mastery');
 const content=JSON.parse(await readFile(join(f.runtimeRoot,'syllabus',f.courseId,'rev-1','content.json'),'utf8'));
 expect(content.versionBlueprints.map((v:any)=>[v.id,v.title,v.learningGoal])).toEqual(state.versions.map((v:any)=>[v.id,v.title,v.goal]));
 expect(content.versionBlueprints[1].scope).toContain('刑冲合害破');
 const config=JSON.stringify(content); expect(config).not.toMatch(/CFA|PV\/FV|货币时间价值|投资建议/);
 expect(config).toContain('旧总结背景'); expect(config).toContain('相克不等于坏事');
 for(const value of Object.values(state.learningBoundary)) for(const text of Array.isArray(value)?value:[value]) expect(config).toContain(text);
 expect(config).toContain('不请求出生信息');
 expect(report.historicalEvidence.records[0]).toEqual(state.versions[0]);
 expect(await readFile(join(f.runtimeRoot,'legacy-adaptive-import.json'),'utf8')).toBe('existing CFA report');
 expect(await readFile(join(f.runtimeRoot,'syllabus','cfa--level-1','sentinel.json'),'utf8')).toBe('existing CFA package');
 const events=await readFile(join(f.runtimeRoot,'authoring','events.jsonl'),'utf8'); expect(events.startsWith(f.prefix)).toBe(true);
 expect(events.slice(f.prefix.length)).toContain('syllabus-activate');
 expect((await readdir(f.runtimeRoot))).not.toContain('adaptive');
 expect(await importer!.verifyAdditionalLegacyAdaptiveImport(f)).toEqual(report);
 expect(JSON.parse(await readFile(join(f.runtimeRoot,'legacy-imports',f.courseId+'.json'),'utf8'))).toEqual(report);
});
it('replays read-only while preserving later progress and sessions', async()=> {
 const f=await fixture(); const report=await importer!.importAdditionalLegacyAdaptiveCourse(f);
 await new LearningStore(join(f.runtimeRoot,'learning','sessions'),join(f.runtimeRoot,'learning','progress')).saveProgress({courseId:f.courseId,syllabusRevisionId:report.syllabusRevisionId,completedBlueprintIds:['v1','v2'],completedAt:{v1:'2026-06-17',v2:'2026-10-09'},updatedAt:'2026-10-09'});
 await mkdir(join(f.runtimeRoot,'adaptive',f.courseId),{recursive:true}); await writeFile(join(f.runtimeRoot,'adaptive',f.courseId,'later.json'),'later real session');
 const before=await tree(f.runtimeRoot); expect(await importer!.importAdditionalLegacyAdaptiveCourse(f)).toEqual(report); expect(await tree(f.runtimeRoot)).toEqual(before);
});
it.each(['syllabus','progress','adaptive','sessions','events','report'] as const)('rejects scoped partial %s without mutating runtime',async kind=> {
 const f=await fixture();
 if(kind==='syllabus'||kind==='adaptive') await mkdir(join(f.runtimeRoot,kind,f.courseId),{recursive:true});
 if(kind==='progress') {await mkdir(join(f.runtimeRoot,'learning','progress'),{recursive:true}); await writeFile(join(f.runtimeRoot,'learning','progress',f.courseId+'.json'),'{}');}
 if(kind==='sessions') {await mkdir(join(f.runtimeRoot,'learning','sessions'),{recursive:true});await writeFile(join(f.runtimeRoot,'learning','sessions','sess-0000000000000000.json'),JSON.stringify({courseId:f.courseId}));}
 if(kind==='events') await writeFile(join(f.runtimeRoot,'authoring','events.jsonl'),f.prefix.replace('cfa--level-1',f.courseId));
 if(kind==='report') {await mkdir(join(f.runtimeRoot,'legacy-imports'),{recursive:true});await writeFile(join(f.runtimeRoot,'legacy-imports',f.courseId+'.json'),'{}');}
 const before=await tree(f.runtimeRoot); await expect(importer!.importAdditionalLegacyAdaptiveCourse(f)).rejects.toThrow(); expect(await tree(f.runtimeRoot)).toEqual(before);
});
it.each(['missing','invalid'] as const)('rejects mastered with %s completion date before writes',async kind=> {
 const f=await fixture();const state=JSON.parse(await readFile(join(f.docs,'course-state.json'),'utf8')); if(kind==='missing')delete state.versions[0].completedAt; else state.versions[0].completedAt='2026-02-30'; await writeFile(join(f.docs,'course-state.json'),JSON.stringify(state));
 const before=await tree(f.runtimeRoot);await expect(importer!.importAdditionalLegacyAdaptiveCourse(f)).rejects.toThrow();expect(await tree(f.runtimeRoot)).toEqual(before);
});
it.each(['source','summary','contract','scope','pointer','course','event'] as const)('rejects changed %s on verified replay',async kind=> {
 const f=await fixture();await importer!.importAdditionalLegacyAdaptiveCourse(f);
 const file=kind==='source'?join(f.docs,'course-state.json'):kind==='summary'?join(f.docs,'v1_summary.md'):kind==='contract'?join(f.runtimeRoot,'syllabus',f.courseId,'contract','rev-1','content.json'):kind==='scope'?join(f.runtimeRoot,'syllabus',f.courseId,'rev-1','content.json'):kind==='pointer'?join(f.runtimeRoot,'syllabus',f.courseId,'current.json'):kind==='course'?join(f.runtimeRoot,'syllabus',f.courseId,'course.json'):join(f.runtimeRoot,'authoring','events.jsonl');
 if(kind==='source'||kind==='summary')await writeFile(file,(await readFile(file,'utf8'))+'\nchanged');
 else if(kind==='event') {const lines=(await readFile(file,'utf8')).trim().split('\n').map(line=>JSON.parse(line));lines.at(-1).requestHash='changed';await writeFile(file,lines.map(line=>JSON.stringify(line)).join('\n')+'\n');}
 else {const value=JSON.parse(await readFile(file,'utf8'));if(kind==='scope')value.versionBlueprints[1].scope='altered scope';if(kind==='contract')value.contract.competencyGoal='altered goal';if(kind==='pointer')value.activation.requestHash='changed';if(kind==='course')value.courseId='other';await writeFile(file,JSON.stringify(value));}
 const before=await tree(f.runtimeRoot);await expect(importer!.importAdditionalLegacyAdaptiveCourse(f)).rejects.toThrow();expect(await tree(f.runtimeRoot)).toEqual(before);
});
it('refuses createCourse false without writing contract or events',async()=> {
 const f=await fixture();const before=await tree(f.runtimeRoot);const spy=vi.spyOn(SyllabusStore.prototype,'createCourse').mockResolvedValueOnce(false);
 try {await expect(importer!.importAdditionalLegacyAdaptiveCourse(f)).rejects.toThrow(/course/i);expect(await tree(f.runtimeRoot)).toEqual(before);} finally {spy.mockRestore();}
});
it('leaves failed import without report and rejects retry rather than overwriting partial state',async()=> {
 const f=await fixture();const spy=vi.spyOn(LearningStore.prototype,'saveProgress').mockRejectedValueOnce(new Error('storage failure'));
 try {await expect(importer!.importAdditionalLegacyAdaptiveCourse(f)).rejects.toThrow('storage failure');} finally {spy.mockRestore();}
 await expect(readFile(join(f.runtimeRoot,'legacy-imports',f.courseId+'.json'))).rejects.toThrow();const before=await tree(f.runtimeRoot);await expect(importer!.importAdditionalLegacyAdaptiveCourse(f)).rejects.toThrow();expect(await tree(f.runtimeRoot)).toEqual(before);
});

it('rejects rehashed scope corruption against the independent completed import report',async()=> {
 const f=await fixture();await importer!.importAdditionalLegacyAdaptiveCourse(f);
 const base=join(f.runtimeRoot,'syllabus',f.courseId,'rev-1');
 const content=JSON.parse(await readFile(join(base,'content.json'),'utf8')); content.versionBlueprints[1].scope='changed valid scope';
 const bytes=JSON.stringify(content,null,2);await writeFile(join(base,'content.json'),bytes);
 const manifest=JSON.parse(await readFile(join(base,'manifest.json'),'utf8'));manifest.contentSha256=createHash('sha256').update(bytes).digest('hex');await writeFile(join(base,'manifest.json'),JSON.stringify(manifest));
 await expect(importer!.verifyAdditionalLegacyAdaptiveImport(f)).rejects.toThrow();
});
