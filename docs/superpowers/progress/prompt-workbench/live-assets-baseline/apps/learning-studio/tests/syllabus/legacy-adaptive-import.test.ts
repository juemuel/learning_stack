import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { importLegacyAdaptiveCourse, verifyLegacyAdaptiveImport } from "../../src/modules/syllabus/legacy-adaptive-import.js";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
const roots: string[] = [];
afterAll(async() => {
  for (const r of roots) await rm(r, {
    recursive: true,
    force: true
  });
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(),'legacy-import-'));
  roots.push(root);
  const dataRoot = join(root,'data');
  const docs = join(dataRoot,'cfa','level-1','docs');
  await mkdir(docs, {
    recursive: true
  });
  const state = {
    course:'CFA Level I',
    versions: Array.from({
      length: 10
    }, (_, i) => ({
      id:`v${i+1}`,
      title:`Topic ${i+1}`,
      goal:`解释主题 ${i+1}`,
      topic:`topic ${i+1}`,
      knowledgeTags: ['concept'],
      status: i === 0?'completed':'planned',
      ...(i === 0?{
        completedAt:'2026-06-17'
      }
      : {
      }),
      examWeight:'UNVERIFIED',
      currentStep:'old-step'
    })),
    interactionRules: ['/course runtime instruction']
  };
  await writeFile(join(docs,'course-state.json'), JSON.stringify(state));
  await writeFile(join(docs,'v2_learn.html'),'original HTML');
  return {
    dataRoot,
    runtimeRoot: join(root,'runtime'),
    courseId:'cfa--level-1',
    docs,
    state
  };
}
it('imports ten exact blueprints through approved and activated packages without changing legacy bytes', async() => {
  const f = await fixture();
const before = await readFile(join(f.docs,'course-state.json'));
const r = await importLegacyAdaptiveCourse(f);
expect(r.completedBlueprintIds).toEqual(['v1']);
expect(r.blueprintIds).toEqual(f.state.versions.map(v => v.id));
expect(await readFile(join(f.docs,'course-state.json'))).toEqual(before);
expect(await readFile(join(f.docs,'v2_learn.html'),'utf8')).toBe('original HTML');
expect(await verifyLegacyAdaptiveImport(f)).toEqual(r);
const content = await readFile(join(f.runtimeRoot,'syllabus', f.courseId,'rev-1','content.json'),'utf8');
expect(content).not.toContain('UNVERIFIED');
expect(content).not.toContain('old-step');
expect(content).not.toContain('/course');
expect(JSON.parse(content).versionBlueprints.map((v: any) => [v.id, v.title, v.learningGoal])).toEqual(f.state.versions.map(v => [v.id, v.title, v.goal]));
});
it('safe replay preserves later progress byte for byte', async() => {
  const f = await fixture();
const r = await importLegacyAdaptiveCourse(f);
const store = new LearningStore(join(f.runtimeRoot,'learning','sessions'), join(f.runtimeRoot,'learning','progress'));
await store.saveProgress({
    courseId: f.courseId,
    syllabusRevisionId: r.syllabusRevisionId,
    completedBlueprintIds: ['v1',
    'v2'],
    completedAt: {
      v1:'2026-06-17',
      v2:'2026-10-09T00:00:00Z'
    },
    updatedAt:'2026-10-09T00:00:00Z'
  });
const path = join(f.runtimeRoot,'learning','progress',`${f.courseId}.json`);
const before = await readFile(path);
expect(await importLegacyAdaptiveCourse(f)).toEqual(r);
expect(await readFile(path)).toEqual(before);
});
it('rejects existing runtime without complete report and changed source or corrupted package', async() => {
  const f = await fixture();
await mkdir(f.runtimeRoot);
await expect(importLegacyAdaptiveCourse(f)).rejects.toThrow();
const g = await fixture();
await importLegacyAdaptiveCourse(g);
await writeFile(join(g.runtimeRoot,'syllabus', g.courseId,'rev-1','content.json'),'{}');
await expect(verifyLegacyAdaptiveImport(g)).rejects.toThrow();
const h = await fixture();
await importLegacyAdaptiveCourse(h);
await writeFile(join(h.docs,'course-state.json'),'{}');
await expect(importLegacyAdaptiveCourse(h)).rejects.toThrow();
});
it('rejects malformed completion date and identity without publishing runtime', async() => {
  const f = await fixture();
f.state.versions[0]!.completedAt = '2026-02-30';
await writeFile(join(f.docs,'course-state.json'), JSON.stringify(f.state));
await expect(importLegacyAdaptiveCourse(f)).rejects.toThrow();
await expect(readFile(join(f.runtimeRoot,'legacy-adaptive-import.json'))).rejects.toThrow();
const g = await fixture();
await expect(importLegacyAdaptiveCourse({
    ...g,
    courseId:'../escape'
  })).rejects.toThrow();
});
import { validateRealGenerationEnvironment } from '../../scripts/start-cfa-learning.js';
it('formal startup refuses absent real config and every fake generator selector', () => {
  expect(() => validateRealGenerationEnvironment({
  })).toThrow();
for (const key of ['LEARNING_STUDIO_OUTLINE_GENERATOR','LEARNING_STUDIO_CONTRACT_GENERATOR','LEARNING_STUDIO_VERSION_GENERATOR','LEARNING_STUDIO_ADAPTIVE_GENERATOR','LEARNING_STUDIO_ANSWER_JUDGE'])expect(() => validateRealGenerationEnvironment({
    LEARNING_STUDIO_AI_BASE_URL:'https://provider.example/v1',
    LEARNING_STUDIO_AI_MODEL:'model',
    [key]:'fake'
  })).toThrow();
expect(validateRealGenerationEnvironment({
    LEARNING_STUDIO_AI_BASE_URL:'https://provider.example/v1',
    LEARNING_STUDIO_AI_MODEL:'model'
  }).model).toBe('model');
});
it.each(['scope','pointer','course','event'] as const)('rejects schema-valid tamper of %s on replay', async(kind) => {
  const f = await fixture();
await importLegacyAdaptiveCourse(f);
const file = kind === 'scope'?join(f.runtimeRoot,'syllabus', f.courseId,'rev-1','content.json'): kind === 'pointer'?join(f.runtimeRoot,'syllabus', f.courseId,'current.json'): kind === 'course'?join(f.runtimeRoot,'syllabus', f.courseId,'course.json'): join(f.runtimeRoot,'authoring','events.jsonl');
if (kind === 'event') {
    const lines = (await readFile(file,'utf8')).trim().split('\n').map(line => JSON.parse(line));
lines[lines.length-1].requestHash = 'bad-hash';
await writeFile(file, lines.map(line => JSON.stringify(line)).join('\n')+'\n');
  }
  else{
    const value = JSON.parse(await readFile(file,'utf8'));
if (kind === 'scope')value.versionBlueprints[1].scope = 'altered valid scope';
if (kind === 'pointer')value.activation.requestHash = 'altered-hash';
if (kind === 'course')value.courseId = 'different-course';
await writeFile(file, JSON.stringify(value, null, 2));
  }
  await expect(verifyLegacyAdaptiveImport(f)).rejects.toThrow();
});
import { vi } from 'vitest';
it('does not publish partially staged import when progress persistence fails', async () => {
  const f = await fixture();
  const spy = vi.spyOn(LearningStore.prototype, 'saveProgress').mockRejectedValueOnce(new Error('simulated storage failure'));
  try {
    await expect(importLegacyAdaptiveCourse(f)).rejects.toThrow('simulated storage failure');
    await expect(readFile(join(f.runtimeRoot, 'legacy-adaptive-import.json'))).rejects.toThrow();
    await expect(verifyLegacyAdaptiveImport(f)).rejects.toThrow();
  } finally {
    spy.mockRestore();
  }
});
it('uses existing production assessment types and normal course identity', async () => {
  const f = await fixture();
  await importLegacyAdaptiveCourse(f);
  const course = JSON.parse(await readFile(join(f.runtimeRoot, 'syllabus', f.courseId, 'course.json'), 'utf8'));
  const content = JSON.parse(await readFile(join(f.runtimeRoot, 'syllabus', f.courseId, 'rev-1', 'content.json'), 'utf8'));
  expect(course.kind).toBe('new');
  expect(content.teachingNorms.learningDesign.assessment.formats).toEqual(['short-answer', 'single-choice']);
  expect(content.teachingNorms.requiredContentSections).toEqual(['概念讲解', '示例', '小实验', '小结']);
  expect(content.versionBlueprints[1].scope).toContain('concept');
});
