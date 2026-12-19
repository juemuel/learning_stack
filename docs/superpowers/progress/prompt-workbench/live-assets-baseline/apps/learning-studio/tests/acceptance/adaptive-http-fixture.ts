import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { AdaptiveStore } from "../../src/modules/adaptive/adaptive-store.js";
import { ProtocolProvider } from "./adaptive-protocol-provider.js";
export { ProtocolProvider } from "./adaptive-protocol-provider.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import { ReviewStore } from "../../src/modules/review/review-store.js";
import { AdaptiveGenerationService } from "../../src/modules/adaptive/adaptive-generation-service.js";
import { AdaptiveLearningService } from "../../src/modules/adaptive/adaptive-learning-service.js";

import { observeGenerationExecutions } from "./adaptive-generation-tracker.js";
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
export async function httpHarness(provider: ProtocolProvider | null = new ProtocolProvider(), constraints: { blockMaximum?: number; observeGeneration?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), "adaptive-acceptance-"));
  cleanups.push(() => rm(root, { recursive: true, force: true, maxRetries: 10 }));
  const tracker = constraints.observeGeneration ? observeGenerationExecutions(root) : undefined;
  if (tracker) cleanups.push(async () => { tracker.dispose(); });
  const contractGenerator = new FakeContractGenerator();
  const originalGenerate = contractGenerator.generate.bind(contractGenerator);
  contractGenerator.generate = async input => {
    const draft = await originalGenerate(input);
    draft.contract.assessment.relationshipPattern = "anchored-and-activity-end";
    if (constraints.blockMaximum !== undefined) draft.contract.contentPolicy.loadRules.push({ metric: "content-block-count", target: "contentBlocks", maximum: constraints.blockMaximum, unit: "blocks" });
    return draft;
  };
  const options = { catalog: createFakeCatalog(), runtimeRoot: root, contractGenerator, outlineGenerator: new FakeOutlineGenerator(), versionGenerator: null, adaptiveGenerator: provider, answerJudge: null };
  let app = await buildServer(options);
  let base = await app.listen({ host: "127.0.0.1", port: 0 });
  cleanups.push(async () => { await app.close(); });
  const request = async (path: string, body?: unknown, key?: string) => {
    const response = await fetch(base + path, { method: body !== undefined || key ? "POST" : "GET", headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(key ? { "Idempotency-Key": key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  const seeded = await request("/api/authoring/contract/generate", { seed: "Learn compound interest" }, "seed");
  const courseId = seeded.body.courseId;
  const approved = await request(`/api/authoring/courses/${courseId}/contract/approve`, { expectedDraftRevision: 0 }, "approve");
  await request(`/api/authoring/courses/${courseId}/syllabus/generate`, { contractRevisionId: approved.body.contractRevisionId }, "outline");
  const store = new AdaptiveStore(root);
  const syllabus = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const contractStore = new ContractStore(join(root, "syllabus"));
  const lock = new CourseLock();
  const learning = new LearningStore(join(root, "learning", "sessions"), join(root, "learning", "progress"));
  return { root, store, provider, courseId, request,
    async waitForGenerationIdle() { if (!tracker) throw new Error("Generation observation is not enabled"); await tracker.waitForIdle(); },
    faultLearning() {
      const generation = new AdaptiveGenerationService({ store, syllabus, contractStore, learning, lock,
        generator: null, strategyName: "explicit-crash-fixture", crashPoint: point => { if (point === "input-written") throw new Error("job allocation interrupted"); } });
      return new AdaptiveLearningService({ store, syllabus, learning, lock, generation, review: new ReviewStore(join(root, "review")) });
    },
    async activatePending() {
      const service = new SyllabusService({ store: syllabus, contractStore, lock, events: new EventLog(join(root, "authoring", "events.jsonl")), generator: null, contractGenerator: null, quarantineRoot: join(root, "quarantine"),
        adaptiveActivation: { prepareLocked: async identity => { await store.ensurePending(identity); }, afterCommitted: async () => { throw new Error("bootstrap interrupted"); } } });
      return service.activate(courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0, runtimeMode: "adaptive-activity" }, "activate");
    }, get base() { return base; },
    async activate() { return request(`/api/authoring/courses/${courseId}/syllabus/activate`, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0, runtimeMode: "adaptive-activity" }, "activate"); },
    async restart() { await app.close(); app = await buildServer(options); base = await app.listen({ host: "127.0.0.1", port: 0 }); },
    async view() { const run = (await store.listRuns())[0]!; return (await request(`/api/learning/sessions/${run.sessionId}`)).body; }
  };
}
export async function eventually<T>(read: () => Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 8000;
  while (true) { const value = await read(); if (ready(value)) return value; if (Date.now() > deadline) throw new Error("Timeout: " + JSON.stringify(value)); await new Promise(resolve => setTimeout(resolve, 20)); }
}
