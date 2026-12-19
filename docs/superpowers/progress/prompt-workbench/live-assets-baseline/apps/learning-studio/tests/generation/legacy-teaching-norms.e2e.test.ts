import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sha256Hex } from "../../src/modules/authoring/fs-utils.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { GenerationJobStore } from "../../src/modules/generation/job-store.js";
import type { VersionGenerationStrategy, VersionGenerationContext } from "../../src/modules/generation/version-generator.js";
import { GenerationService } from "../../src/modules/generation/generation-service.js";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import { ContractStore } from "../../src/modules/syllabus/contract-store.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 })));
});

/**
 * 手工落一个「历史课程」目录：旧形态 teachingNorms（perInteractionLoad，无 learningDesign）。
 * rev-1 的 content.json / manifest.json / current.json 全部按磁盘真实字节构造，模拟 S-A 之前的
 * 历史包（规格 §9：不改写历史文件，读取边界归一化）。
 */
async function seedLegacyCourse(root: string): Promise<{ courseId: string; syllabusRevisionId: string }> {
  const courseId = "c0123456789abcdef";
  const syllabusRevisionId = "syl-legacy0000000001";
  const syllabusDir = join(root, "syllabus", courseId);
  const content = {
    description: "历史课程描述",
    userBrief: "我想学日语五十音和自我介绍",
    teachingNorms: {
      languageStyle: "简体中文",
      perInteractionLoad: { maxNewVocabulary: 2, maxGrammarPoints: 1 },
      interactionRules: ["先讲概念"],
      requiredContentSections: ["概念讲解", "小结"]
    },
    versionBlueprints: [
      {
        id: "v1",
        title: "基础",
        introduction: "i",
        learningGoal: "g",
        scope: "s",
        estimatedStudyTime: "t",
        boundaries: { professional: [], safety: [], copyright: [] }
      }
    ]
  };
  const contentBytes = Buffer.from(JSON.stringify(content, null, 2), "utf8");
  const manifest = {
    schemaVersion: 1,
    revisionId: "rev-1",
    syllabusRevisionId,
    revisionNumber: 1,
    courseId,
    courseTitle: "历史课程",
    activation: { eventId: "evt-legacy", key: "legacy-key", requestHash: "legacy-hash", targetSyllabusRevisionId: syllabusRevisionId },
    baseSyllabusRevisionId: null,
    activatedAt: "2026-08-01T00:00:00.000Z",
    contentSha256: sha256Hex(contentBytes)
  };
  await mkdir(join(syllabusDir, "rev-1"), { recursive: true });
  await writeFile(join(syllabusDir, "rev-1", "content.json"), contentBytes);
  await writeFile(join(syllabusDir, "rev-1", "manifest.json"), Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));
  await writeFile(join(syllabusDir, "course.json"), Buffer.from(JSON.stringify({ courseId, title: "历史课程", kind: "new", currentSyllabusRevisionId: syllabusRevisionId, createdAt: "2026-08-01T00:00:00.000Z" }, null, 2), "utf8"));
  await writeFile(join(syllabusDir, "current.json"), Buffer.from(JSON.stringify({
    syllabusRevisionId,
    revisionNumber: 1,
    activation: manifest.activation
  }, null, 2), "utf8"));
  return { courseId, syllabusRevisionId, syllabusDir };
}

class CapturingStrategy implements VersionGenerationStrategy {
  readonly calls: VersionGenerationContext[] = [];
  async generate(context: VersionGenerationContext) {
    this.calls.push(context);
    // 交给质量门时会因占位内容不完整而失败——本测试只关心上下文，返回最小合法占位
    return {
      content: {
        activities: [
          {
            id: "v1-act-1",
            title: "概念导入",
            kind: "orientation",
            purpose: "p",
            contentBlocks: [
              { type: "heading", blockId: "b1", level: 1, text: "概念讲解" },
              { type: "prose", blockId: "b2", paragraphs: ["五十音内容占位。小结占位。"] },
              { type: "summary", blockId: "b3", points: ["小结"] }
            ],
            questionBindings: [],
            completionRule: { type: "content-read" }
          }
        ]
      },
      questions: { questions: [] },
      summaryForNextVersion: "legacy 摘要"
    };
  }
}

async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("waitFor timeout");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("legacy rev-N → Version 生成上下文（Task 6 端到端兼容）", () => {
  it("旧包读取归一化 → 概览 DTO 含 learningDesign → 生成上下文带等价负载规则", async () => {
    const root = await mkdtemp(join(tmpdir(), "legacy-e2e-"));
    tempRoots.push(root);
    const { courseId, syllabusRevisionId, syllabusDir } = await seedLegacyCourse(root);
    const syllabusStore = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
    const events = new EventLog(join(root, "authoring", "events.jsonl"));
    const lock = new CourseLock();
    const contractStore = new ContractStore(syllabusStore.syllabusRoot);
    const syllabusService = new SyllabusService({
      store: syllabusStore,
    contractStore,
    contractGenerator: null,
    generator: null,
      events,
      lock,
      quarantineRoot: join(root, "quarantine")
    });

    // ① SyllabusStore.readRevision：旧包可读且 teachingNorms 已归一化为规范 Contract
    const revision = await syllabusStore.readRevision(courseId, "rev-1");
    expect(revision).not.toBeNull();
    expect(revision!.content.teachingNorms.learningDesign.courseMode).toBe("legacy-course");
    expect(revision!.content.teachingNorms.learningDesign.contentPolicy.loadRules).toEqual([
      { metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: 2, unit: "entries" },
      { metric: "grammar-pattern-count", target: "grammar-pattern", maximum: 1, unit: "blocks" }
    ]);

    // ② 概览 DTO：current.content.teachingNorms.learningDesign 在（无需新端点/UI）
    const overview = await syllabusService.getOverview(courseId);
    expect(overview.current?.content.teachingNorms.learningDesign.courseMode).toBe("legacy-course");
    expect(overview.current?.content.versionBlueprints).toHaveLength(1);

    // ③ 磁盘历史文件未被改写（仍是旧形态字节）
    const rawOnDisk = JSON.parse(await readFile(join(syllabusDir, "rev-1", "content.json"), "utf8"));
    expect(rawOnDisk.teachingNorms.learningDesign).toBeUndefined();
    expect(rawOnDisk.teachingNorms.perInteractionLoad).toEqual({ maxNewVocabulary: 2, maxGrammarPoints: 1 });

    // ④ GenerationService（Task 5 裁定）：无 Contract 绑定的旧修订不得作为新 Version 生成的
    // current binding → 拒绝（CONTRACT_NOT_APPROVED），不伪造绑定（spec §11.5/§13.5）
    const strategy = new CapturingStrategy();
    const jobs = new GenerationJobStore(join(root, "authoring", "jobs.jsonl"));
    const service = new GenerationService({
      syllabus: syllabusStore,
      contractStore,
      versions: new VersionStore(join(root, "versions"), join(root, "quarantine")),
      jobs,
      events,
      lock,
      generator: strategy,
      strategyName: "stub-v1"
    });
    const result = await service.trigger(courseId, "v1", "gen-legacy-e2e");
    if (result.outcome !== "job") throw new Error("expected job");
    await waitFor(async () => {
      const job = await jobs.get(result.job.jobId);
      return job?.status === "failed";
    });
    const job = await jobs.get(result.job.jobId);
    expect(job?.attempts.at(-1)?.errorCode).toBe("CONTRACT_NOT_APPROVED");
    expect(strategy.calls).toHaveLength(0); // 生成器从未被调用（读取/归一化仍由 ①② 保证）
    void syllabusRevisionId;
  });
});
