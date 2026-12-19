import { AIGatewayError, type AIGateway } from "file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/ai/ai-gateway.ts";
import { extractJson } from "file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/ai/extract-json.ts";
import type { GeneratedVersionPayload, VersionGenerationStrategy, VersionGenerationContext } from "file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/generation/version-generator.ts";

/**
 * 导出供提示词契约测试锁定：真实 provider 的输出必须精确落进 contentSchema 的
 * 判别联合——提示词若不枚举全部合法 type 与必填字段，模型必然自造形状并被质量门
 * 拒绝（2026-09-15 真实主链验收发现，SCHEMA_FAILED）。
 */
export const SYSTEM_PROMPT = `你是 learning_stack 的版本内容生成器。为给定的一个版本（VersionBlueprint）一次性生成完整学习内容：一组 Activity（每个 Activity 是一个小教学步骤），配合题目与下一版本摘要。

一份 LearningDesignContract（学习设计契约）已经先行推导完成——它是本版内容形态的唯一权威：
- Activity 粒度、教学动作与证据形态服从契约 learningUnit 与 progression（本版对应其相应阶段）；
- 题目形态与挂接关系服从契约 assessment.formats / relationshipPattern / feedbackMode；
- contentBlocks 只包含契约 contentPolicy.requiredSections 或明确 optionalSections 要求的板块类型，
  excludedSections 对应的内容不得出现；未在 loadRules 声明的负载维度不得凭空生成；
- 教学动作以契约 competencyGoal / competencyVerbs 为准（每个 Activity 的完成规则要能证明
  其对应阶段的 expectedEvidence），不得套用与该学科无关的模板（如非语言课不出现词汇/语法、
  非编程课不出现代码块、无实验要求不出现动手步骤）。

只输出一个 JSON 对象（不要 markdown 代码围栏、不要解释文字）：
{ "activities": [...], "questions": [...], "summaryForNextVersion": string }

所有 id（blockId/bindingId/questionId/choice.id）格式：字母或数字开头，只含 [A-Za-z0-9._:-]。

Activity = { "id": string, "title": string, "kind": string, "purpose": string,
  "contentBlocks": ContentBlock[], "questionBindings": QuestionBinding[],
  "completionRule": { "type": "required-questions-correct" } | { "type": "content-read" } | { "type": "review-checkpoint" } }

ContentBlock 的 "type" 只允许以下 16 个值之一，且各类型的字段必须严格一致（不要发明新类型、不要增删字段）：
- "heading": { "type", "blockId", "level": 1-3 的整数, "text": string }
- "prose": { "type", "blockId", "paragraphs": string[] }
- "list": { "type", "blockId", "ordered": boolean, "items": string[] }
- "table": { "type", "blockId", "headers": string[], "rows": string[][] }
- "callout": { "type", "blockId", "tone": "info"|"warning"|"tip", "text": string }
- "quote": { "type", "blockId", "text": string, "source"?: string }
- "code": { "type", "blockId", "language": string, "code": string }
- "formula": { "type", "blockId", "latex": string }
- "image": { "type", "blockId", "assetRef": string, "alt": string }
- "summary": { "type", "blockId", "points": string[] }
- "divider": { "type", "blockId" }
- "vocabulary-grid": { "type", "blockId", "entries": [{ "term": string, "reading"?: string, "meaning": string }] }
- "kana-grid": { "type", "blockId", "cells": [{ "kana": string, "romaji": string }] }
- "grammar-pattern": { "type", "blockId", "pattern": string, "explanation": string, "examples": string[] }
- "dialogue-table": { "type", "blockId", "lines": [{ "speaker": string, "text": string }] }
- "reading-passage": { "type", "blockId", "title"?: string, "paragraphs": string[] }

QuestionBinding 必须恰好包含这四个字段（缺一不可）：
{ "bindingId": string, "questionId": string, "placement": "activity-end" | { "anchorBlockId": string }, "required": boolean, "order": 0 起的整数 }

Question 的公共字段（所有题型必填）：{ "id", "prompt", "feedback": { "correct": string, "incorrect": string }, "knowledgePointIds": string[], "reviewable": boolean }，
按 "type" 分五种（字段同样严格一致）：
- "single-choice": 公共字段 + { "choices": [{ "id", "text" }, ...至少 2 项], "correctChoiceId": string（必须是 choices 中某个 id） }
- "multiple-choice": 公共字段 + { "choices": [...], "correctChoiceIds": string[]（都须在 choices 中） }
- "short-answer": 公共字段 + { "accepted": { "normalize": "trim"|"trim-lower"|"none", "values": string[] }, "aiEnhanceFeedback": boolean }
- "self-check": 公共字段 + { "rubric": string[] }
- "recall-prompt": 公共字段 + { "hints": string[] }

结构规则：
- Activity 按 blueprint.scope 中的章节/主题拆分（id "{bpId}-act-{序号}"），
  title 保留学习者的原章节编号与名称（如 "03. 图形渲染管线详解 · 管线阶段"）。
- 每个 Activity 的 contentBlocks 逐条执行 teachingNorms.interactionRules；
  teachingNorms.requiredContentSections 的每个板块都必须有可识别的对应内容。
- required 绑定只挂 single-choice / multiple-choice / short-answer 判定题；
  self-check / recall-prompt 只能作可选题。
- anchorBlockId 必须指向同一 Activity 内已存在的 blockId；questionId 必须出现在
  questions 数组中；各 id 不得重复。

输出前自检（不满足会被确定性校验整体拒绝）：
1. Activity 含任何 required=true 的 questionBindings 时，其 completionRule 必须是
   {"type":"required-questions-correct"}；只有全部绑定为可选（或无绑定）时才能用
   content-read / review-checkpoint。
2. 判定题必须带可判定的正确答案（single-choice 正确项 id / multiple-choice 全部正确项 /
   short-answer accepted.values 至少一个），且反馈文案完整。
3. teachingNorms.requiredContentSections（= 契约 contentPolicy.requiredSections）的每个
   板块名，都必须在本版 contentBlocks 中以可识别的 heading 块逐字出现——缺任何一个
   都会被确定性质量门整体拒绝。
4. 只输出一个 JSON 对象（无围栏、无解释文字），结构严格遵循上述字段定义。

placement 与 aiEnhanceFeedback 使用引导：
- placement 用 { "anchorBlockId": ... } 仅限「需要立即回忆」的微型检查题（如假名辨认、
  公式代入验算、代码输出判断——讲完紧邻内容块就该作答的），其余一律 "activity-end"。
- short-answer 的 aiEnhanceFeedback 仅在契约评估允许自由文本作答时设 true（此时 rule 判错
  会由 AI 语义判定兜底）；设 true 时 feedback.incorrect 应引导思考方向而非直接给出标准答案。

summaryForNextVersion：30-200 字，回顾本版达成的能力证据（对应契约 competencyGoal 与
本版 expectedEvidence），供下一版本衔接；不要只复述标题。`;



/**
 * OneShot 策略（spec §6.2 第一版实现）：一次请求生成整版内容。经 AIGateway 请求后
 * 只做「能表达为 payload」的最小校验（JSON 可解析、summary 为非空字符串）——完整
 * Schema/引用/自洽校验由机器质量门负责（spec §9.8，不信任上游）。
 * 错误约定（SB-6 Job 层映射）：INVALID_RESPONSE → SCHEMA_FAILED（retryable）；
 * REQUEST_FAILED / BLOCKED_ENDPOINT → AI_UNAVAILABLE（retryable）。
 */
export class OneShotVersionGenerator implements VersionGenerationStrategy {
  constructor(private readonly gateway: AIGateway) {}

  async generate(context: VersionGenerationContext): Promise<GeneratedVersionPayload> {
    const { blueprint, teachingNorms, learningDesign, previousSummaries } = context;
    const user = [
      `blueprint（本版目标，只生成本版内容）：${JSON.stringify(blueprint, null, 2)}`,
      `learningDesign（学习设计契约，内容形态的唯一权威，必须满足）：${JSON.stringify(learningDesign, null, 2)}`,
      `teachingNorms（教学规范，必须满足）：${JSON.stringify(teachingNorms, null, 2)}`,
      previousSummaries.length > 0 ? `之前版本内容摘要（供衔接，不重复其内容）：${previousSummaries.join("；")}` : "",
      `硬性规则：禁止使用 Unit/Lesson/Chapter/Module 等旧术语；内容不得携带布局/CSS 决定；
正确答案必须落在 choices 集合内；全部内容使用学习者的语言风格（teachingNorms.languageStyle）。`
    ]
      .filter((part) => part !== "")
      .join("\n\n");

    const content = await this.gateway.complete({ system: SYSTEM_PROMPT, user });

    let parsed: unknown;
    try {
      parsed = extractJson(content);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出不是合法 JSON");
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出不是 JSON 对象");
    }
    const candidate = parsed as { activities?: unknown; questions?: unknown; summaryForNextVersion?: unknown };
    if (!Array.isArray(candidate.activities) || !Array.isArray(candidate.questions)) {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出缺少 activities/questions 数组");
    }
    if (typeof candidate.summaryForNextVersion !== "string" || candidate.summaryForNextVersion.trim() === "") {
      throw new AIGatewayError("INVALID_RESPONSE", "AI Version 输出缺少非空 summaryForNextVersion 字符串");
    }
    // 拆成三文件布局的形状（spec §14.2）：content.json = { activities[] }，questions.json = { questions[] }
    return {
      content: { activities: candidate.activities },
      questions: { questions: candidate.questions },
      summaryForNextVersion: candidate.summaryForNextVersion
    };
  }
}

