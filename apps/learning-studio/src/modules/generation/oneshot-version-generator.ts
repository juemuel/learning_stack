import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import type { GeneratedVersionPayload, VersionGenerationStrategy, VersionGenerationContext } from "./version-generator.js";

const SYSTEM_PROMPT = `你是 learning_stack 的版本内容生成器。为给定的一个版本（VersionBlueprint）一次性生成完整学习内容：一组 Activity（每个 Activity 是一个小教学步骤，对应大纲范围中的一个章节或主题），配合题目与下一版本摘要。

只输出一个 JSON 对象（不要 markdown 代码围栏、不要解释文字）：
{ "activities": [...], "questions": [...], "summaryForNextVersion": string }

Activity = { "id": string, "title": string, "kind": string, "purpose": string,
  "contentBlocks": [...], "questionBindings": [...],
  "completionRule": { "type": "required-questions-correct" } | { "type": "content-read" } | { "type": "review-checkpoint" } }

结构规则：
- Activity 粒度 = 一个小教学步骤（一个概念 + 一个示例 + 一个小实验），不是整章堆叠；
  blueprint.scope 中每个章节/主题按此粒度拆分（id "{bpId}-act-{序号}"），
  title 保留学习者的原章节编号与名称（如 "03. 图形渲染管线详解 · 管线阶段"）。
- 每个 Activity 的 contentBlocks 按 teachingNorms.interactionRules 逐条执行，并满足：
  * 以故事或实际问题开场（prose）；
  * 一次只讲一个小代码块或概念块（code 或 heading+prose）；
  * 新概念、新 API 与参数首次出现时就地解释（prose 或 callout tone:"tip"）；
  * 以一个小实验收尾（callout tone:"tip"，含可动手的验证步骤、预期结果、
    以及一个常见错误及其现象）；
  * 概念抽象处必须附一个比喻或类比（prose）。
- 代码类课程：示例必须是可运行的最小代码段（type:"code"），并解释"为什么这么写"，
  保持从原理到 API 的因果顺序；图形类额外给出渲染管线阶段对照。
- 传统文化类：以结构关系与象征分析为主，不大段复制经典原文；避免绝对化与宿命论表达。

完成规则：
- 概念 / 导览类章节 → {type:"content-read"}。
- 含练习的章节 → {type:"required-questions-correct"}；required 绑定只挂
  single-choice / multiple-choice / short-answer 判定题；学习者大纲中的
  "AI 练习 / AI 调试" 提示转为考查同一知识点的选择题或简答题（题干保留其实践语境）。
- 阶段末尾 → {type:"review-checkpoint"}，挂 self-check（rubric = 本阶段检查点清单）。
- anchorBlockId 必须指向同一 Activity 内已存在的 blockId；questionId 必须出现在
  questions 数组中。

题目设计规则：
- 必做题（required）考查当节核心概念，其中至少一道测试"应用到新例子"，而非仅复述。
- 每个版本至少一道 self-check，rubric 覆盖闭卷回忆四关：一分钟复述 / 三要点清单 /
  应用到新例子 / 说出一个常见错误。
- 所有 rule 判定题 reviewable: true（供后续复习轨复用原题）。

summaryForNextVersion 必须按以下分段书写（以换行分隔，供下一版本衔接，并作为
未来的闭卷回忆卡与间隔复习素材）：
【核心概念】…
【关键代码】…
【实验记录】…
【常见错误】…
【回忆检查点】…（3 个闭卷问题）`;

/** 剥掉可能的 markdown 代码围栏后解析 JSON。 */
function extractJson(content: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(content);
  const raw = (fenced ? fenced[1] : content).trim();
  return JSON.parse(raw);
}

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
    const { blueprint, teachingNorms, previousSummaries } = context;
    const user = [
      `blueprint（本版目标，只生成本版内容）：${JSON.stringify(blueprint, null, 2)}`,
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
