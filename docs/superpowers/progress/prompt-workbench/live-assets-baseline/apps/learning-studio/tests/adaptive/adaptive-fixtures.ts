import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { AdaptiveStore } from "../../src/modules/adaptive/adaptive-store.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import type { PlanContext, ActivityContext, GeneratedActivity } from "../../src/modules/adaptive/adaptive-generator.js";
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true, maxRetries: 10 }))); });
export async function harness(options: { loadMaximum?: number; loadRules?: PlanContext["learningDesign"]["contentPolicy"]["loadRules"] } = {}) {
  const root = await mkdtemp(join(tmpdir(), "adaptive-gen-"));
  roots.push(root);
  const store = new AdaptiveStore(root);
  const syllabus = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const contractStore = new ContractStore(syllabus.syllabusRoot);
  const learning = new LearningStore(join(root, "sessions"), join(root, "progress"));
  const lock = new CourseLock();
  const fakeContract = new FakeContractGenerator();
  const contractGenerator: typeof fakeContract = {
    async generate(input) {
      const record = await fakeContract.generate(input);
      if (options.loadMaximum !== undefined) record.contract.contentPolicy.loadRules.push({ metric: "content-block-count", target: "contentBlocks", maximum: options.loadMaximum, unit: "blocks" });
      if (options.loadRules) record.contract.contentPolicy.loadRules = options.loadRules;
      return record;
    }
  };
  const service = new SyllabusService({ store: syllabus, contractStore, lock, events: new EventLog(join(root, "events.jsonl")), contractGenerator, generator: new FakeOutlineGenerator(), quarantineRoot: join(root, "quarantine") });
  const seeded = await service.generateContract({ seed: "Learn compound interest" }, "seed");
  const approved = await service.approveContract(seeded.courseId, { expectedDraftRevision: 0 }, "approve");
  await service.generateOutlineFromContract(seeded.courseId, approved.contractRevisionId, "outline");
  const activated = await service.activate(seeded.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0, runtimeMode: "adaptive-activity" }, "activate");
  const current = activated.overview.current!;
  const identity = { courseId: seeded.courseId, syllabusRevisionId: current.syllabusRevisionId, blueprintId: current.content.versionBlueprints[0]!.id, learnerId: "default" as const };
  const { run } = await store.ensurePending(identity);
  const context: PlanContext = { identity, blueprint: current.content.versionBlueprints[0]!, teachingNorms: current.content.teachingNorms, learningDesign: current.content.teachingNorms.learningDesign, contractRevisionId: approved.contractRevisionId, previousSummaries: [] };
  return { root, store, syllabus, contractStore, learning, lock, run, context, service };
}
export function activity(context: ActivityContext): GeneratedActivity {
  return { activity: { id: context.slot.slotId, title: context.slot.title, kind: "reading", purpose: context.slot.goal, contentBlocks: [ { type: "prose", blockId: context.slot.slotId + "-body", paragraphs: [context.slot.goal, ...context.slot.requiredSections] } ], questionBindings: [], completionRule: { type: "content-read" } }, questions: [], coveredGoals: context.slot.requiredCoverage, teachingSummary: "Concept, terminology, example and derivation retained." };
}
export async function waitFor(check: () => Promise<boolean>) {
  const deadline = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("adaptive timeout");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

/** Publish a new approved current contract while keeping the activated syllabus unchanged. */
export async function approveReplacementContract(h: Awaited<ReturnType<typeof harness>>) {
  const original = (await h.contractStore.readCurrentRevision(h.run.courseId))!;
  await h.contractStore.writeDraft(h.run.courseId, {
    courseId: h.run.courseId, ...original.content, draftRevision: 1,
    contract: { ...original.content.contract, learnerLevel: "Replacement contract level",
      contentPolicy: { ...original.content.contract.contentPolicy, requiredSections: ["Replacement contract section"] } },
    updatedAt: "2026-10-08T00:00:00.000Z"
  });
  const approved = await h.service.approveContract(h.run.courseId, { expectedDraftRevision: 1 }, "replacement-approve");
  return { original, approved };
}
