import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { AdaptiveStore } from "../../src/modules/adaptive/adaptive-store.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import type { RunIdentity } from "../../src/shared/adaptive-contracts.js";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

it("activation_allocates_before_external_call and replays the same pending identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "adaptive-activate-"));
  roots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const adaptive = new AdaptiveStore(root);
  const lock = new CourseLock();
  const events = new EventLog(join(root, "events.jsonl"));
  const seen: string[] = [];
  const service = new SyllabusService({
    store, lock, events, contractStore: new ContractStore(store.syllabusRoot),
    contractGenerator: null, generator: new FakeOutlineGenerator(), quarantineRoot: join(root, "quarantine"),
    adaptiveActivation: {
      async prepareLocked(identity: RunIdentity) {
        expect(await events.completedEvent("activate")).toBeNull();
        seen.push((await adaptive.ensurePending(identity)).run.runId);
      },
      async afterCommitted(identity: RunIdentity) {
        expect(await events.completedEvent("activate")).not.toBeNull();
        await lock.withLock(identity.courseId, async () => {
          const pending = await adaptive.ensurePending(identity);
          expect(pending.created).toBe(false);
          seen.push(pending.run.runId);
        });
        return { status: "queued" as const };
      }
    }
  } as ConstructorParameters<typeof SyllabusService>[0]);
  const generated = await service.generateOutline({ userBrief: "Compound interest" }, "outline");
  const body = { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0, runtimeMode: "adaptive-activity" as const };
  await service.activate(generated.courseId, body, "activate");
  await service.activate(generated.courseId, body, "activate");
  expect(seen).toHaveLength(3);
  expect(new Set(seen).size).toBe(1);
});

import { buildServer } from "../../src/server/app.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import { FakeAdaptiveGenerator } from "../../src/modules/adaptive/adaptive-generator.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { waitFor } from "./adaptive-fixtures.js";
import { vi } from "vitest";

it.each([true, false])("actual server activation uses an explicit adaptive seam: %s", async injected => {
  const root = await mkdtemp(join(tmpdir(), "adaptive-app-"));
  roots.push(root);
  vi.stubEnv("LEARNING_STUDIO_ADAPTIVE_GENERATOR", "fake");
  const store = new AdaptiveStore(root);
  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot: root, outlineGenerator: new FakeOutlineGenerator(), contractGenerator: new FakeContractGenerator(), versionGenerator: new FakeVersionGenerator(), ...(injected ? { adaptiveGenerator: new FakeAdaptiveGenerator() } : {}) });
  try {
    const seed = await app.inject({ method: "POST", url: "/api/authoring/contract/generate", headers: { "idempotency-key": "seed" }, payload: { seed: "Learn compound interest" } });
    expect(seed.statusCode).toBe(201);
    const courseId = seed.json().courseId;
    const approved = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/contract/approve`, headers: { "idempotency-key": "approve" }, payload: { expectedDraftRevision: 0 } });
    await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/generate`, headers: { "idempotency-key": "outline" }, payload: { contractRevisionId: approved.json().contractRevisionId } });
    const body = { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0, runtimeMode: "adaptive-activity" };
    const url = `/api/authoring/courses/${courseId}/syllabus/activate`;
    const response = await app.inject({ method: "POST", url, headers: { "idempotency-key": "activate" }, payload: body });
    expect(response.statusCode).toBe(200);
    const run = (await store.listRuns())[0]!;
    expect(run.runtimeMode).toBe("adaptive-activity");
    await waitFor(async () => {
      const jobs = await store.listJobs(run.runId);
      if (injected && jobs.some(job => job.status === "failed")) throw new Error("unexpected generation failure: " + JSON.stringify(jobs));
      return jobs.some(job => job.status === (injected ? "succeeded" : "failed") && job.kind === (injected ? "activity" : "plan"));
    }).catch(async error => { throw new Error(String(error) + " jobs=" + JSON.stringify(await store.listJobs(run.runId))); });
    const before = await store.listJobs(run.runId);
    await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    await app.inject({ method: "POST", url, headers: { "idempotency-key": "activate" }, payload: body });
    expect(await store.listJobs(run.runId)).toEqual(before);
    expect((await store.listRuns()).map(entry => entry.runId)).toEqual([run.runId]);
    if (injected) expect((await store.readRun(run.runId))!.activityRefs).toHaveLength(1);
    else expect(before[0]!.errorCode).toBe("AI_UNAVAILABLE");
  } finally { await app.close(); vi.unstubAllEnvs(); }
});
it("startup activation compensation allocates pending under the course lock before terminal event", async () => {
  const root = await mkdtemp(join(tmpdir(), "adaptive-activate-crash-"));
  roots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const adaptive = new AdaptiveStore(root);
  const events = new EventLog(join(root, "events.jsonl"));
  let held = false;
  let interrupted = true;
  class TrackingLock extends CourseLock {
    override withLock<T>(courseId: string, action: () => Promise<T>): Promise<T> {
      return super.withLock(courseId, async () => { held = true; try { return await action(); } finally { held = false; } });
    }
  }
  const lock = new TrackingLock();
  const service = new SyllabusService({ store, lock, events, contractStore: new ContractStore(store.syllabusRoot), contractGenerator: null, generator: new FakeOutlineGenerator(), quarantineRoot: join(root, "quarantine"), adaptiveActivation: {
    async prepareLocked(identity) { expect(held).toBe(true); if (interrupted) throw new Error("pending write interrupted"); await adaptive.ensurePending(identity); },
    async afterCommitted() { return { status: "not-started" }; }
  } });
  const generated = await service.generateOutline({ userBrief: "Compound interest" }, "outline");
  const body = { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0, runtimeMode: "adaptive-activity" as const };
  await expect(service.activate(generated.courseId, body, "activate")).rejects.toThrow("pending write interrupted");
  expect(await events.completedEvent("activate")).toBeNull();
  interrupted = false;
  await service.startupRecovery();
  expect(await events.completedEvent("activate")).not.toBeNull();
  expect(await adaptive.listRuns()).toHaveLength(1);
});
