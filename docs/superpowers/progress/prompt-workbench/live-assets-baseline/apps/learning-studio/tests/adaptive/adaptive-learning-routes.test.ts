import { afterEach, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { learningHarness } from "./adaptive-learning-fixtures.js";
import { harness, waitFor } from "./adaptive-fixtures.js";
const apps: Awaited<ReturnType<typeof buildServer>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
async function setup() {
  const h = await harness();
  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot: h.root, outlineGenerator: null, contractGenerator: null, versionGenerator: null, adaptiveGenerator: null });
  apps.push(app);
  await waitFor(async () => (await h.store.listJobs(h.run.runId)).every(job => job.status !== "queued" && job.status !== "running"));
  const start = (key: string) => app.inject({ method: "POST", url: "/api/learning/sessions", headers: { "idempotency-key": key }, payload: { courseId: h.run.courseId, blueprintId: h.run.blueprintId } });
  return { ...h, app, start };
}
it("start binds pending identity with a safe discriminator across start keys", async () => {
  const h = await setup();
  const first = await h.start("one");
  expect(first.statusCode).toBe(200);
  expect(first.json()).toEqual({ created: false, runtimeMode: "adaptive-activity", session: { sessionId: h.run.sessionId, runId: h.run.runId, runtimeMode: "adaptive-activity" } });
  expect((await h.start("two")).json()).toEqual(first.json());
  expect(await h.store.listRuns()).toHaveLength(1);
});
it("GET pending view is safe and does not allocate generation", async () => {
  const h = await setup();
  const view = await h.app.inject({ method: "GET", url: `/api/learning/sessions/${h.run.sessionId}` });
  expect(view.statusCode).toBe(200);
  expect(view.json()).toMatchObject({ runtimeMode: "adaptive-activity", activities: [], slots: [], generation: { status: "failed" } });
  const jobs = await h.store.listJobs(h.run.runId);
  await h.app.inject({ method: "GET", url: `/api/learning/sessions/${h.run.sessionId}` });
  expect(await h.store.listJobs(h.run.runId)).toEqual(jobs);
});
it("adaptive mode rejects old whole-version generation before provider checks", async () => {
  const h = await setup();
  const result = await h.app.inject({ method: "POST", url: `/api/courses/${h.run.courseId}/versions/${h.run.blueprintId}/generation`, headers: { "idempotency-key": "old" } });
  expect(result.statusCode).toBe(409);
  expect(result.json().code).toBe("RUNTIME_MODE_CONFLICT");
});

async function readyApp() {
  const h = await learningHarness();
  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot: h.root, outlineGenerator: null, contractGenerator: null, versionGenerator: null, adaptiveGenerator: null });
  apps.push(app);
  await waitFor(async () => (await h.store.listJobs(h.run.runId)).every(job => job.status !== "queued" && job.status !== "running"));
  return { ...h, app };
}
it.each([
  { body: { answer: "121" }, key: "key" },
  { body: { answer: "121", activitySnapshotId: "act-snap-2222222222222222", extra: true }, key: "key" },
  { body: { answer: { value: "121" }, activitySnapshotId: "act-snap-2222222222222222" }, key: "key" },
  { body: { answer: "121", activitySnapshotId: "act-snap-2222222222222222" }, key: "" }
])("adaptive attempt route rejects malformed request %j before writes", async ({ body, key }) => {
  const h = await readyApp();
  const before = await h.store.readSession(h.run.sessionId);
  const result = await h.app.inject({ method: "POST", url: `/api/learning/sessions/${h.run.sessionId}/question-bindings/b/attempts`, headers: key ? { "idempotency-key": key } : {}, payload: body });
  expect(result.statusCode).toBe(400);
  expect(await h.store.readSession(h.run.sessionId)).toEqual(before);
});
it("actual attempt route dispatches bounded evidence and safe GET removes server fields", async () => {
  const h = await readyApp();
  const submit = () => h.app.inject({ method: "POST", url: `/api/learning/sessions/${h.run.sessionId}/question-bindings/b/attempts`, headers: { "idempotency-key": "wrong" }, payload: { answer: "100", activitySnapshotId: h.snapshot.activitySnapshotId } });
  expect((await submit()).statusCode).toBe(200);
  expect((await submit()).json()).toMatchObject({ result: "incorrect" });
  const view = (await h.app.inject({ method: "GET", url: `/api/learning/sessions/${h.run.sessionId}` })).json();
  expect(view.session.attempts).toHaveLength(1);
  expect(JSON.stringify(view)).not.toMatch(/evidenceId|accepted|correctChoice|requestHash|feedback|\"answer\"/);
});
it("version status exposes adaptive readiness independently from whole-version snapshots", async () => {
  const h = await readyApp();
  const result = await h.app.inject({ method: "GET", url: `/api/courses/${h.run.courseId}/versions` });
  expect(result.json().versions[0]).toMatchObject({ runtimeMode: "adaptive-activity", sessionId: h.run.sessionId, runId: h.run.runId, hasSnapshot: false, ready: true, plannedCount: 2, readyCount: 1, completedCount: 0 });
});
it("explicit continue route requires key and returns existing status when learner has not completed current slot", async () => {
  const h = await readyApp();
  const url = `/api/learning/sessions/${h.run.sessionId}/continue`;
  expect((await h.app.inject({ method: "POST", url })).statusCode).toBe(400);
  expect((await h.app.inject({ method: "POST", url, headers: { "idempotency-key": "continue" } })).statusCode).toBe(200);
});
