import { afterEach, expect, it, vi } from 'vitest';
import { httpHarness, eventually } from '../acceptance/adaptive-http-fixture.js';
import { ReviewStore } from '../../src/modules/review/review-store.js';
import { AdaptiveStore } from '../../src/modules/adaptive/adaptive-store.js';
afterEach(() => vi.restoreAllMocks());
it.each(['review','next-run'])('read-only completed status preserves pending completion recovery after %s failure',async fault=>{
 const h=await httpHarness();await h.activate();let view=await eventually(h.view,v=>v.activities.length===1);const sessionId=view.session.sessionId;
 for(let order=0;order<3;order++){
  view=await eventually(h.view,v=>v.activities.length>order);const activitySnapshotId=view.activitySources[order].source.activitySnapshotId;
  const suffix=order===1?'activities/step-1/complete':'question-bindings/step-'+order+'-binding/attempts';
  expect((await h.request('/api/learning/sessions/'+sessionId+'/'+suffix,{activitySnapshotId,...(order===1?{}:{answer:'right'})},'done'+order)).status).toBe(200);
 }
 let failed=false;
 if(fault==='review') {const original=ReviewStore.prototype.saveItem;vi.spyOn(ReviewStore.prototype,'saveItem').mockImplementation(async function(this:ReviewStore,item){if(!failed&&item.questionId==='step-2-question'){failed=true;throw new Error('review unavailable');}return original.call(this,item);});}
 else {const original=AdaptiveStore.prototype.ensurePending;vi.spyOn(AdaptiveStore.prototype,'ensurePending').mockImplementation(async function(this:AdaptiveStore,identity){if(!failed&&identity.blueprintId==='v2'){failed=true;throw new Error('pending unavailable');}return original.call(this,identity);});}
 await h.request('/api/learning/sessions/'+sessionId+'/complete-version',{},'finish');expect(failed).toBe(true);
 const before=await h.store.readSession(sessionId);const runsBefore=await h.store.listRuns();const inputsBefore=h.provider!.inputs.length;
 const states=await h.request('/api/courses/'+h.courseId+'/versions');expect(states.body.versions[0].completed).toBe(false);
 const detail=await h.request('/api/courses/'+h.courseId+'/versions/v1/details');expect(detail.status).toBe(409);expect(detail.body.code).toBe('RECOVERY_REQUIRED');
 expect(await h.store.readSession(sessionId)).toEqual(before);expect(await h.store.listRuns()).toEqual(runsBefore);expect(h.provider!.inputs.length).toBe(inputsBefore);
 const continued=await h.request('/api/learning/sessions/'+sessionId+'/continue',{},'resume');expect([200,202]).toContain(continued.status);
 expect((await h.request('/api/courses/'+h.courseId+'/versions')).body.versions[0].completed).toBe(true);
 expect((await h.request('/api/courses/'+h.courseId+'/versions/v1/details')).status).toBe(200);
 expect((await h.store.readSession(sessionId))!.attempts).toEqual(before!.attempts);expect((await h.store.readSession(sessionId))!.endedAt).toBe(before!.endedAt);
},15000);
