import type { LearningDesignContract, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";
import { declaredMaximum } from "../syllabus/teaching-norms.js";

/**
 * Version 生成 seam（spec §6.2 VersionGenerationStrategy；S-B 设计包 B/D）。
 * 身份（courseId + syllabusRevisionId + blueprintId）由服务层在触发时固定并随快照存储，
 * 策略只负责「从上下文到内容载荷」的合成（spec §6.3：策略不影响存储结构/学习页/协议）。
 * 实现：OneShotVersionGenerator（真实 provider，运行默认）与 FakeVersionGenerator
 * （仅测试/显式开发模式，VERSION_GENERATOR=fake 或测试注入）。
 */
export interface VersionGenerationContext {
  blueprint: VersionBlueprint;
  /** course 级教学规范（spec §5.4）：约束如何教（必备板块、互动规则等），生成器必须满足。 */
  teachingNorms: TeachingNorms;
  /** 学习设计契约（spec 2026-09-14 §6.3，来自归一化后的 teachingNorms.learningDesign）：活动粒度/评估/负载的唯一权威。 */
  learningDesign: LearningDesignContract;
  /** 之前版本的内容摘要（spec §9.7 summaryForNextVersion 按序），供跨版本上下文。 */
  previousSummaries: string[];
}

/**
 * 生成器原始输出：content/questions 保持 unknown——机器质量门（runQualityGate）自持
 * zod 校验与结构自洽检查，不信任上游已解析（spec §9.8；gateVersion sb-mvp-1）。
 */
export interface GeneratedVersionPayload {
  content: unknown;
  questions: unknown;
  summaryForNextVersion: string;
}

export interface VersionGenerationStrategy {
  generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload>;
}

/** 确定性上限：防止异常长的 sections 列表撑爆占位结构（Fake 自身约束，非质量门）。 */
const MAX_SECTION_HEADINGS = 8;

/** 负载声明 → 占位块数量：未声明 = 0（不生成）；null（无上限）= 2；数值 = min(2, 上限)。 */
function placeholderCount(maximum: number | null | undefined): number {
  if (maximum === undefined) return 0;
  if (maximum === null) return 2;
  return Math.min(2, maximum);
}

/**
 * 确定性离线生成器：固定三段结构（content-read → required-questions-correct →
 * review-checkpoint），内容锚定 blueprint 字段并逐一覆盖 teachingNorms.requiredContentSections
 * （保证质量门检查 4）；负载块仅按 Contract 声明的 loadRules 指标生成（上限 0 不产生对应块）。
 * **仅测试与显式开发模式可用**（VERSION_GENERATOR=fake 或 buildServer 注入）；
 * 运行装配绝不回落到它（未配置 provider → null → Job 层受控失败）。
 */
export class FakeVersionGenerator implements VersionGenerationStrategy {
  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    const { blueprint, learningDesign, previousSummaries } = context;
    const id = blueprint.id;

    const act1Blocks: unknown[] = [
      { type: "heading", blockId: `${id}-act-1-b1`, level: 1, text: `${blueprint.title} · 概念讲解` },
      {
        type: "prose",
        blockId: `${id}-act-1-b2`,
        paragraphs: [blueprint.introduction, `学习目标：${blueprint.learningGoal}`, `内容范围：${blueprint.scope}`]
      }
    ];
    for (const section of learningDesign.contentPolicy.requiredSections.slice(0, MAX_SECTION_HEADINGS)) {
      act1Blocks.push({ type: "heading", blockId: `${id}-act-1-h-${section.length}-${act1Blocks.length}`, level: 2, text: section });
      act1Blocks.push({
        type: "prose",
        blockId: `${id}-act-1-p-${act1Blocks.length}`,
        paragraphs: [`围绕「${blueprint.scope}」的${section}内容（开发模式占位，正式内容由真实生成器提供）。`]
      });
    }
    if (previousSummaries.length > 0) {
      act1Blocks.push({
        type: "prose",
        blockId: `${id}-act-1-prev`,
        paragraphs: [`前序版本摘要：${previousSummaries.join("；")}`]
      });
    }
    act1Blocks.push({
      type: "summary",
      blockId: `${id}-act-1-sum`,
      points: [`学习目标：${blueprint.learningGoal}`, `内容范围：${blueprint.scope}`]
    });

    const act2Blocks: unknown[] = [
      { type: "heading", blockId: `${id}-act-2-b1`, level: 2, text: `示例` },
      { type: "prose", blockId: `${id}-act-2-b2`, paragraphs: [`完成以下练习以达成「${blueprint.learningGoal}」。`] }
    ];
    // 负载块仅按 Contract 声明的指标生成（未声明的指标不凭空产生内容，spec 2026-09-14 §8.2#3）
    const vocabCount = placeholderCount(declaredMaximum(learningDesign, "vocabulary-entry-count"));
    if (vocabCount > 0) {
      act2Blocks.push({
        type: "vocabulary-grid",
        blockId: `${id}-act-2-vocab`,
        entries: Array.from({ length: vocabCount }, (_, index) => ({
          term: `${id}-术语${index + 1}`,
          meaning: `「${blueprint.scope}」中的关键术语（占位 ${index + 1}）。`
        }))
      });
    }
    const grammarCount = placeholderCount(declaredMaximum(learningDesign, "grammar-pattern-count"));
    if (grammarCount > 0) {
      act2Blocks.push({
        type: "grammar-pattern",
        blockId: `${id}-act-2-gram`,
        pattern: `${blueprint.scope} 的核心句型`,
        explanation: `用于达成「${blueprint.learningGoal}」的关键句式（开发模式占位）。`,
        examples: [`示例：${blueprint.learningGoal}`]
      });
    }

    return {
      content: {
        activities: [
          {
            id: `${id}-act-1`,
            title: "概念导入",
            kind: "orientation",
            purpose: `为「${blueprint.learningGoal}」建立最小概念地基。`,
            contentBlocks: act1Blocks,
            questionBindings: [],
            completionRule: { type: "content-read" }
          },
          {
            id: `${id}-act-2`,
            title: "核心练习",
            kind: "practice",
            purpose: `通过刻意练习检验「${blueprint.learningGoal}」。`,
            contentBlocks: act2Blocks,
            questionBindings: [
              { bindingId: `${id}-bind-1`, questionId: `${id}-q-1`, placement: "activity-end", required: true, order: 0 },
              { bindingId: `${id}-bind-2`, questionId: `${id}-q-2`, placement: "activity-end", required: true, order: 1 },
              { bindingId: `${id}-bind-3`, questionId: `${id}-q-3`, placement: "activity-end", required: false, order: 2 }
            ],
            completionRule: { type: "required-questions-correct" }
          },
          {
            id: `${id}-act-3`,
            title: "小结检查点",
            kind: "summary",
            purpose: "复盘本版本掌握情况，形成闭环。",
            contentBlocks: [
              { type: "heading", blockId: `${id}-act-3-b1`, level: 2, text: "小结" },
              {
                type: "prose",
                blockId: `${id}-act-3-b2`,
                paragraphs: [`回顾「${blueprint.scope}」：确认能独立说明学习目标，并完成一次自评。`]
              },
              {
                type: "summary",
                blockId: `${id}-act-3-sum`,
                points: [`学习目标：${blueprint.learningGoal}`, `内容范围：${blueprint.scope}`]
              }
            ],
            questionBindings: [{ bindingId: `${id}-bind-4`, questionId: `${id}-q-4`, placement: "activity-end", required: false, order: 0 }],
            completionRule: { type: "review-checkpoint" }
          }
        ]
      },
      questions: {
        questions: [
        {
          id: `${id}-q-1`,
          type: "single-choice",
          prompt: `「${blueprint.title}」的核心学习目标是？`,
          feedback: {
            correct: "正确。这就是本版本要达成的目标。",
            incorrect: "再想一想：目标应与课程介绍中的学习目标一致。"
          },
          knowledgePointIds: [`${id}-core`],
          reviewable: true,
          choices: [
            { id: "c-a", text: blueprint.learningGoal },
            { id: "c-b", text: `与「${blueprint.scope}」无关的目标` },
            { id: "c-c", text: "跳过所有练习直接结业" }
          ],
          correctChoiceId: "c-a"
        },
        {
          id: `${id}-q-2`,
          type: "single-choice",
          prompt: "本版本的内容范围是？",
          feedback: {
            correct: "正确。范围即课程介绍中的内容范围。",
            incorrect: "范围以课程介绍为准，不包含其他主题。"
          },
          knowledgePointIds: [`${id}-scope`],
          reviewable: true,
          choices: [
            { id: "c-a", text: blueprint.scope },
            { id: "c-b", text: "课程之外的高级主题" },
            { id: "c-c", text: "其他学科的内容" }
          ],
          correctChoiceId: "c-a"
        },
        {
          id: `${id}-q-3`,
          type: "short-answer",
          prompt: "用自己的话复述本版本的学习目标（与课程介绍一致即可）。",
          feedback: {
            correct: "复述一致，进入下一题。",
            incorrect: "请对照学习目标原文后重试（可选题，不影响完成）。"
          },
          knowledgePointIds: [`${id}-core`],
          reviewable: true,
          accepted: { normalize: "trim", values: [blueprint.learningGoal.slice(0, 500)] },
          aiEnhanceFeedback: false
        },
        {
          id: `${id}-q-4`,
          type: "self-check",
          prompt: "对照检查点自评本版本掌握情况。",
          feedback: { correct: "", incorrect: "" },
          knowledgePointIds: [],
          reviewable: false,
          rubric: [`能复述学习目标：${blueprint.learningGoal.slice(0, 120)}`, `能说明内容范围：${blueprint.scope.slice(0, 120)}`]
        }
        ]
      },
      summaryForNextVersion: truncate(
        `本版本（${blueprint.title}）围绕「${blueprint.scope}」展开：${blueprint.introduction} 学习目标：${blueprint.learningGoal}。完成概念讲解、示例练习与小结检查点即达成。`,
        4000
      )
    };
  }
}

function truncate(text: string, maxLength: number): string {
  return text.length <= maxLength ? text : text.slice(0, maxLength);
}
