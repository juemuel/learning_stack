import { readFile, writeFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { buildActivityRequest, buildActivityEditorRequest, buildActivityAssessmentReviewRequest, parseAdaptiveJson } from 'C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/adaptive/ai-adaptive-generator.ts';

async function main() {
 const root = 'D:/proj/learning_stack/.learning-studio/cfa-adaptive';
 const runId = 'run-c7a88d143d2e47e3', jobId = 'adapt-job-2e43023dec3647a2', snapshotId = 'act-snap-9be29ca7ecd64b96';
 const runDir = join(root, 'adaptive/chinese-metaphysics/syl-850eb684b4c04cf3/v2', runId);
 const diag = join(root, 'adaptive-diagnostics', jobId);
 const json = async (p: string) => JSON.parse(await readFile(p, 'utf8'));
 const sha = (p: string | Buffer) => createHash('sha256').update(p).digest('hex');
 const checks: Record<string, boolean> = {};
 const input = await json(join(runDir, 'inputs', jobId + '.json'));
 const job = await json(join(runDir, 'jobs', jobId + '.json'));
 const run = await json(join(runDir, 'run.json'));
 const plan = await json(join(runDir, 'plan.json'));
 const session = await json(join(runDir, 'session.json'));
 const manifest = await json(join(runDir, 'activities', snapshotId, 'manifest.json'));
 const contentBytes = await readFile(join(runDir, 'activities', snapshotId, 'content.json'));
 const questionBytes = await readFile(join(runDir, 'activities', snapshotId, 'questions.json'));
 const publishedActivity = JSON.parse(contentBytes.toString('utf8'));
 const publishedQuestions = JSON.parse(questionBytes.toString('utf8'));
 const raw = await Promise.all(['1.draft', '1.editor', '1'].map(stem => readFile(join(diag, stem + '.txt'))));
 const parsed = raw.map(bytes => parseAdaptiveJson(bytes.toString('utf8'))) as any[];
 const original = buildActivityRequest(input.context);
 const requests = [original, buildActivityEditorRequest(input.context, parsed[0], original), buildActivityAssessmentReviewRequest(original, parsed[1])];
 const inputHash = sha(JSON.stringify(input));
 const stages = [];
 for (let i = 0; i < 3; i++) {
  const stem = ['1.draft', '1.editor', '1'][i];
  const phase = ['draft', 'editor', 'final'][i];
  const metadata = await json(join(diag, stem + '.json'));
  const computedRawHash = sha(raw[i]);
  const computedRequestHash = sha(JSON.stringify(requests[i]));
  checks[phase + 'RawHash'] = computedRawHash === metadata.rawHash;
  checks[phase + 'RequestHash'] = computedRequestHash === metadata.requestHash;
  checks[phase + 'ByteCounts'] = metadata.savedBytes === raw[i].length && metadata.originalBytes === raw[i].length && metadata.truncated === false;
  checks[phase + 'Identity'] = metadata.jobId === jobId && metadata.attemptNo === 1 && metadata.phase === phase && metadata.pipelineVersion === 'adaptive-ai-assessment-v2' && metadata.inputHash === inputHash;
  stages.push({ phase, pipelineVersion: metadata.pipelineVersion, savedBytes: raw[i].length, rawHash: computedRawHash, requestHash: computedRequestHash, inputHash: metadata.inputHash });
 }
 checks.frozenInputJobAndRef = job.inputHash === inputHash && manifest.provenance.inputHash === inputHash && run.activityRefs.length === 1 && run.activityRefs[0].inputHash === inputHash && run.activityRefs[0].jobId === jobId && run.activityRefs[0].activitySnapshotId === snapshotId;
 checks.publishedJob = job.status === 'succeeded' && job.attemptNo === 1 && job.candidateSnapshotId === snapshotId && job.runId === runId;
 checks.planIdentity = plan.planId === 'plan-f0084436fe7b438f' && run.planId === plan.planId && manifest.planId === plan.planId;
 checks.editorFinalActivityConserved = isDeepStrictEqual(parsed[1].activity, parsed[2].activity);
 checks.editorFinalCoverageConserved = isDeepStrictEqual(parsed[1].coveredGoals, parsed[2].coveredGoals);
 checks.editorFinalQuestionIdsConserved = isDeepStrictEqual(parsed[1].questions.map((q: any) => q.id), parsed[2].questions.map((q: any) => q.id));
 let normalized = structuredClone(parsed[2]);
 let normalization: any = null;
 try { await access(join(diag, '1.normalization.json')); normalization = await json(join(diag, '1.normalization.json')); } catch (error: any) { if (error.code !== 'ENOENT') throw error; }
 if (normalization) {
  checks.normalizationClosedMapping = normalization.ruleVersion === 'adaptive-short-answer-no-ai-default-v1' && normalization.changes.every((change: any) => /^questions\[\d+\]\.aiEnhanceFeedback$/.test(change.path) && change.from === 'missing' && change.to === false);
  for (const change of normalization.changes) {
   const index = Number(/^questions\[(\d+)\]/.exec(change.path)![1]);
   checks['normalizationAllowedAt' + index] = normalized.questions[index].type === 'short-answer' && !Object.hasOwn(normalized.questions[index], 'aiEnhanceFeedback');
   normalized.questions[index].aiEnhanceFeedback = false;
  }
 }
 checks.publishedBodyMatchesRealFinal = isDeepStrictEqual(publishedActivity, normalized.activity);
 checks.publishedQuestionsMatchRealFinal = isDeepStrictEqual(publishedQuestions, normalized.questions);
 checks.publishedSummaryMatchesRealFinal = isDeepStrictEqual(manifest.teachingSummary, normalized.teachingSummary);
 checks.publishedCoverageMatchesRealFinal = isDeepStrictEqual(manifest.coveredGoals, normalized.coveredGoals);
 checks.publishedManifestHashes = manifest.contentSha256 === sha(contentBytes) && manifest.questionsSha256 === sha(questionBytes);
 checks.noLearningAnswersOrStart = session.attempts.length === 0 && session.activityProgress.length === 0 && session.startedAt === null && session.endedAt === null && session.lastActivityId === null && run.completionArchiveId === null;
 checks.honestRuntimeSemanticMarker = manifest.provenance.validation.semantic === 'not-run' && manifest.provenance.validation.structural === 'passed';
 const report = { status: Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL', auditedAt: new Date().toISOString(), reviewer: 'symbolic_final_review', scope: 'Read-only real three-stage first v2 activity provenance; no provider call and no learning submission', runId, planId: plan.planId, jobId, attemptNo: job.attemptNo, snapshotId, inputHash, stages, checks, normalization, questionCount: publishedQuestions.length, questionIds: publishedQuestions.map((q: any) => q.id), runtimeSemanticValidation: manifest.provenance.validation.semantic, limitations: ['No runtime semantic certificate: independent content review is a separate report.', 'Current first activity assesses classification; it does not prove a new relation question avoids the earlier leading Q2 defect.', 'Seven original sources, 56 historical runtime files, event prefix and readonly import replay are separately rechecked by root.'] };
 await writeFile('D:/proj/learning_stack/docs/superpowers/progress/metaphysics-course-integration/final-provenance-audit.json', JSON.stringify(report, null, 2) + '\n');
 console.log(JSON.stringify({ status: report.status, checks: Object.keys(checks).length, failed: Object.entries(checks).filter(([, good]) => !good).map(([name]) => name), questionCount: report.questionCount, normalization: !!normalization }));
 if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
