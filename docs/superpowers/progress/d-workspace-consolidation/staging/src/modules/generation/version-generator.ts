import type { PromptSnapshot } from "../prompts/prompt-bundle.js";
import type { LearningDesignContract, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";
import type { QuestionSet, VersionSnapshotContent } from "../../shared/version-contracts.js";
import { declaredMaximum } from "../syllabus/teaching-norms.js";

/** 一次版本生成的完整载荷（content.json / questions.json / summary，spec §14.2 三文件语义）。 */
export interface GeneratedVersionPayload {
  content: VersionSnapshotContent;
  questions: QuestionSet;
  summaryForNextVersion: string;
}

/** Version 内容生成策略 seam：实现 = OneShot（真实 provider）与 Fake（测试/显式开发）。 */
export interface VersionGenerationStrategy {
  freezePrompts?(snapshot?:PromptSnapshot): VersionGenerationStrategy;
  generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload>;
}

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
  /** 生成上下文绑定的已批准 Contract revision（Task 5；与 learningDesign 同一 current SyllabusRevision）。 */
  contractRevisionId?: string;
  /** 之前版本的内容摘要（spec §9.7 summaryForNextVersion 按序），供跨版本上下文。 */
  previousSummaries: string[];
}

/** 确定性上限：防止异常长的 sections 列表撑爆占位结构（Fake 自身约束，非质量门）。 */
const MAX_SECTION_HEADINGS = 8;
/** 契约 progression → Activity 的上限（超出部分并入最后一段，保持占位结构有限）。 */
const MAX_STAGE_ACTIVITIES = 4;

/** 负载声明 → 占位块数量：未声明 = 0（不生成）；null（无上限）= 2；数值 = min(2, 上限)。 */
function placeholderCount(maximum: number | null | undefined): number {
  if (maximum === undefined) return 0;
  if (maximum === null) return 2;
  return Math.min(2, maximum);
}

const RULE_FORMATS = new Set(["single-choice", "multiple-choice", "short-answer"]);

/** 契约 assessment.formats → 保序去重的可用形态（未知形态跳过）。 */
function declaredFormats(formats: string[]): string[] {
  const known = formats.filter((format) => RULE_FORMATS.has(format) || format === "self-check" || format === "recall-prompt");
  return [...new Set(known)];
}

/**
 * FakeVersionGenerator（spec §6.3 契约驱动，仅测试/显式开发模式）：
 * - Activity 逐个对应契约 progression 阶段（空 progression 回退单段），purpose 取阶段目的；
 * - 题型保序取自契约 assessment.formats：第一个规则判定形态作为必做题，self-check/recall-prompt
 *   作可选题，声明 self-check 时追加 review-checkpoint 检查点活动；
 * - 必备板块标题与负载块由 contentPolicy 驱动；learningUnit.label 进入检查点标题。
 * 全程无随机、无时间戳；运行装配绝不回落到它（未配置 provider → null → Job 层受控失败）。
 */
export class FakeVersionGenerator implements VersionGenerationStrategy {
  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    const { blueprint, learningDesign, previousSummaries } = context;
    const id = blueprint.id;
    const unitLabel = learningDesign.learningUnit.label;

    const stages =
      learningDesign.progression.length > 0
        ? learningDesign.progression.slice(0, MAX_STAGE_ACTIVITIES)
        : [{ stage: `${unitLabel}导入`, purpose: `为「${blueprint.learningGoal}」建立最小概念地基。`, expectedEvidence: [blueprint.learningGoal] }];
    const lastStageIndex = stages.length - 1;

    const formats = declaredFormats(learningDesign.assessment.formats);
    const ruleFormat = formats.find((format) => RULE_FORMATS.has(format));
    const hasSelfCheck = formats.includes("self-check");
    const hasRecallPrompt = formats.includes("recall-prompt");

    const questions: Array<Record<string, unknown>> = [];
    const questionIdsByFormat = new Map<string, string>();
    for (const format of formats.slice(0, 5)) {
      const questionId = `${id}-q-${questionIdsByFormat.size + 1}`;
      if (format === "single-choice") {
        questions.push({
          id: questionId,
          type: "single-choice",
          prompt: `「${blueprint.title}」的核心学习目标是？`,
          feedback: { correct: "正确。这就是本版本要达成的目标。", incorrect: "再想一想：答案应与课程介绍中的学习目标/范围一致。" },
          knowledgePointIds: [`${id}-core`],
          reviewable: true,
          choices: [
            { id: "c-a", text: blueprint.learningGoal },
            { id: "c-b", text: `与「${blueprint.scope}」无关的目标` },
            { id: "c-c", text: "跳过所有练习直接结业" }
          ],
          correctChoiceId: "c-a"
        });
      } else if (format === "multiple-choice") {
        questions.push({
          id: questionId,
          type: "multiple-choice",
          prompt: `下列哪些属于「${blueprint.title}」本${unitLabel}的内容范围？（全选）`,
          feedback: { correct: "正确，范围以课程介绍为准。", incorrect: "范围以课程介绍为准，不包含其他主题。" },
          knowledgePointIds: [`${id}-scope`],
          reviewable: true,
          choices: [
            { id: "c-a", text: blueprint.scope },
            { id: "c-b", text: "课程之外的高级主题" },
            { id: "c-c", text: "其他学科的内容" }
          ],
          correctChoiceIds: ["c-a"]
        });
      } else if (format === "short-answer") {
        questions.push({
          id: questionId,
          type: "short-answer",
          prompt: "用自己的话复述本版本的学习目标（与课程介绍一致即可）。",
          feedback: { correct: "复述一致，进入下一题。", incorrect: "请对照学习目标原文后重试。" },
          knowledgePointIds: [`${id}-core`],
          reviewable: true,
          accepted: { normalize: "trim", values: [blueprint.learningGoal.slice(0, 500)] },
          aiEnhanceFeedback: false
        });
      } else if (format === "self-check") {
        questions.push({
          id: questionId,
          type: "self-check",
          prompt: "对照检查点自评本版本掌握情况。",
          feedback: { correct: "", incorrect: "" },
          knowledgePointIds: [],
          reviewable: false,
          rubric: stages.map((stage) => `${stage.stage}：${String(stage.expectedEvidence[0] ?? blueprint.learningGoal).slice(0, 120)}`)
        });
      } else if (format === "recall-prompt") {
        questions.push({
          id: questionId,
          type: "recall-prompt",
          prompt: `合上材料，回忆「${blueprint.title}」的要点。`,
          feedback: { correct: "", incorrect: "" },
          knowledgePointIds: [],
          reviewable: false,
          hints: stages.flatMap((stage) => stage.expectedEvidence).slice(0, 4).map((evidence) => String(evidence).slice(0, 200))
        });
      }
      questionIdsByFormat.set(format, questionId);
    }

    // Activity：逐个对应契约 progression 阶段
    const activities: Array<Record<string, unknown>> = [];
    stages.forEach((stage, index) => {
      const isFirst = index === 0;
      const isLast = index === lastStageIndex;
      const activityId = `${id}-act-${index + 1}`;
      const blocks: unknown[] = [
        { type: "heading", blockId: `${activityId}-b1`, level: 1, text: `${blueprint.title} · ${stage.stage}` },
        {
          type: "prose",
          blockId: `${activityId}-b2`,
          paragraphs: [blueprint.introduction, `学习目标：${blueprint.learningGoal}`, `内容范围：${blueprint.scope}`]
        }
      ];
      if (isFirst) {
        // 必备板块标题由 Contract contentPolicy 驱动（质量门做内容覆盖检查）
        for (const section of learningDesign.contentPolicy.requiredSections.slice(0, MAX_SECTION_HEADINGS)) {
          blocks.push({ type: "heading", blockId: `${activityId}-h-${blocks.length}`, level: 2, text: section });
          blocks.push({
            type: "prose",
            blockId: `${activityId}-p-${blocks.length}`,
            paragraphs: [`围绕「${blueprint.scope}」的${section}内容（开发模式占位，正式内容由真实生成器提供）。`]
          });
        }
        if (previousSummaries.length > 0) {
          blocks.push({ type: "prose", blockId: `${activityId}-prev`, paragraphs: [`前序版本摘要：${previousSummaries.join("；")}`] });
        }
      }
      if (isLast) {
        // 负载块仅按 Contract 声明的指标生成（未声明的指标不凭空产生内容，spec §8.2#3）
        const vocabCount = placeholderCount(declaredMaximum(learningDesign, "vocabulary-entry-count"));
        if (vocabCount > 0) {
          blocks.push({
            type: "vocabulary-grid",
            blockId: `${activityId}-vocab`,
            entries: Array.from({ length: vocabCount }, (_, entryIndex) => ({
              term: `${id}-术语${entryIndex + 1}`,
              meaning: `「${blueprint.scope}」中的关键术语（占位 ${entryIndex + 1}）。`
            }))
          });
        }
        const grammarCount = placeholderCount(declaredMaximum(learningDesign, "grammar-pattern-count"));
        if (grammarCount > 0) {
          blocks.push({
            type: "grammar-pattern",
            blockId: `${activityId}-gram`,
            pattern: `${blueprint.scope} 的核心句型`,
            explanation: `用于达成「${blueprint.learningGoal}」的关键句式（开发模式占位）。`,
            examples: [`示例：${blueprint.learningGoal}`]
          });
        }
        blocks.push({
          type: "summary",
          blockId: `${activityId}-sum`,
          points: [`学习目标：${blueprint.learningGoal}`, `内容范围：${blueprint.scope}`]
        });
      }

      // 绑定：只挂最后一个阶段活动；必做题 = 契约声明的第一个规则判定形态，其余按声明作可选题
      const bindings: Array<Record<string, unknown>> = [];
      if (isLast) {
        let order = 0;
        if (ruleFormat !== undefined) {
          bindings.push({ bindingId: `${activityId}-bind-req`, questionId: questionIdsByFormat.get(ruleFormat)!, placement: "activity-end", required: true, order });
          order += 1;
        }
        for (const format of formats) {
          if (format === ruleFormat) continue;
          const questionId = questionIdsByFormat.get(format);
          if (questionId === undefined) continue;
          bindings.push({ bindingId: `${activityId}-bind-${order}`, questionId, placement: "activity-end", required: false, order });
          order += 1;
        }
      }

      activities.push({
        id: activityId,
        title: stage.stage,
        kind: isFirst ? "orientation" : isLast && ruleFormat !== undefined ? "practice" : "concept",
        purpose: stage.purpose,
        contentBlocks: blocks,
        questionBindings: bindings,
        completionRule: isLast && ruleFormat !== undefined ? { type: "required-questions-correct" } : { type: "content-read" }
      });
    });

    // 契约声明 self-check → 追加检查点活动（review-checkpoint + 可选自评/回忆）
    if (hasSelfCheck) {
      const checkpointId = `${id}-act-check`;
      const checkpointBindings: Array<Record<string, unknown>> = [];
      let order = 0;
      if (questionIdsByFormat.has("self-check")) {
        checkpointBindings.push({ bindingId: `${checkpointId}-bind-self`, questionId: questionIdsByFormat.get("self-check")!, placement: "activity-end", required: false, order });
        order += 1;
      }
      if (hasRecallPrompt && questionIdsByFormat.has("recall-prompt")) {
        checkpointBindings.push({ bindingId: `${checkpointId}-bind-recall`, questionId: questionIdsByFormat.get("recall-prompt")!, placement: "activity-end", required: false, order });
      }
      void order;
      activities.push({
        id: checkpointId,
        title: `${unitLabel}小结检查点`,
        kind: "summary",
        purpose: "复盘本版本掌握情况，形成闭环。",
        contentBlocks: [
          { type: "heading", blockId: `${checkpointId}-b1`, level: 2, text: `${unitLabel}小结` },
          { type: "prose", blockId: `${checkpointId}-b2`, paragraphs: [`回顾「${blueprint.scope}」：确认能独立说明学习目标，并完成一次自评。`] },
          { type: "summary", blockId: `${checkpointId}-sum`, points: [`学习目标：${blueprint.learningGoal}`, `内容范围：${blueprint.scope}`] }
        ],
        questionBindings: checkpointBindings,
        completionRule: { type: "review-checkpoint" }
      });
    }

    return {
      content: { activities: activities as GeneratedVersionPayload["content"]["activities"] },
      questions: { questions: questions as GeneratedVersionPayload["questions"]["questions"] },
      summaryForNextVersion: truncate(
        `本版本（${blueprint.title}）围绕「${blueprint.scope}」展开：${blueprint.introduction} 学习目标：${blueprint.learningGoal}。完成 ${stages.map((stage) => stage.stage).join("、")} 各阶段即达成（${unitLabel}粒度）。`,
        4000
      )
    };
  }
}

function truncate(text: string, maxLength: number): string {
  return text.length <= maxLength ? text : text.slice(0, maxLength);
}
