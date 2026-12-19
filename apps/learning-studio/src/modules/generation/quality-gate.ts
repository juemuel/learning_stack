import { validateSnapshotConsistency, versionSnapshotContentSchema, questionSetSchema, type QuestionSet, type VersionSnapshotContent } from "../../shared/version-contracts.js";
import type { LearningDesignContract, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";
import { runLearningDesignQualityGate } from "../syllabus/learning-design-quality-gate.js";
import { boundaryHitsText, exemptProhibition } from "./disclaimer.js";

/** 质量门版本（spec §9.8 / 设计包 B.4）：MVP 确定性七项；检查 3 语义级与检查 6 领域规则显式收窄。 */
export const QUALITY_GATE_VERSION = "sb-mvp-1";

export type DomainRuleChecker = (snapshot: { content: VersionSnapshotContent; questions: QuestionSet }) => string[];

export interface QualityGateInput {
  /** 生成器原始输出（gate 自持 zod 校验，不信任上游已解析）。 */
  content: unknown;
  questions: unknown;
  blueprint: VersionBlueprint;
  teachingNorms: TeachingNorms;
  /** 学习设计契约（spec §8.2：先 Contract 门再内容门）。 */
  learningDesign: LearningDesignContract;
  summaryForNextVersion: string;
  /** 检查 5 禁用词表（MVP 默认空表=通过；结构就位，spec §9.8#5）。
   *  调用方传入 blueprint.boundaries 全部条目：词条逐字严格；句子式规则句只在其被整句复述为
   *  声明时豁免（见 disclaimer.ts）。 */
  bannedTerms?: string[];
  /** 检查 6 领域规则注册表（MVP 缺省空=通过；留扩展接口）。 */
  domainRuleCheckers?: DomainRuleChecker[];
}

export type QualityGateResult =
  | { ok: true; gateVersion: string; checkedAt: string; content: VersionSnapshotContent; questions: QuestionSet }
  | { ok: false; gateVersion: string; errorCode: "SCHEMA_FAILED" | "QUALITY_GATE_FAILED"; issues: string[] };

/** 递归收集快照 JSON 里的全部字符串（检查 4 关键词匹配 / 检查 5 禁用词表用）。 */
function collectTexts(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) collectTexts(item, out);
  else if (value !== null && typeof value === "object") for (const item of Object.values(value)) collectTexts(item, out);
  return out;
}

function isBlank(value: string): boolean {
  return value.trim() === "";
}

/**
 * 机器质量门（spec §9.8；MVP 范围 gateVersion="sb-mvp-1"，全部确定性检查）：
 * 1 Schema 与引用完整性（zod + 一致性校验器）→ SCHEMA_FAILED；
 * 2 结构关系一致性（required↔rule 题、completionRule↔binding、anchor/question 闭合）；
 * 3 内容与答案一致性 **MVP 降级**：判定载荷非空白（choices/正确答案/accepted.values），
 *   语义级启发式与 AI 复核留待后续 gateVersion；
 * 4 teachingNorms：requiredContentSections 关键词匹配 + 词汇/语法负载上限（弱启发式，已知限制）；
 * 5 边界禁用词表（MVP 空表=通过；句子式规则句的整句复述不算越界）；6 领域规则（MVP 空注册表=通过）；
 * 7 summaryForNextVersion 非空且 ≤ 上限。
 */
export function runQualityGate(input: QualityGateInput): QualityGateResult {
  const checkedAt = new Date().toISOString();
  const fail = (errorCode: "SCHEMA_FAILED" | "QUALITY_GATE_FAILED", issues: string[]): QualityGateResult => ({
    ok: false,
    gateVersion: QUALITY_GATE_VERSION,
    errorCode,
    issues
  });

  // ---- 检查 0：Contract 自洽门（spec §8.2：先契约后内容）----
  const contractGate = runLearningDesignQualityGate({
    learningDesign: input.learningDesign,
    teachingNorms: input.teachingNorms,
    blueprints: [input.blueprint]
  });
  if (!contractGate.ok) return fail("QUALITY_GATE_FAILED", contractGate.issues);

  // ---- 检查 1：Schema 与引用完整性 ----
  const content = versionSnapshotContentSchema.safeParse(input.content);
  if (!content.success) {
    return fail("SCHEMA_FAILED", [`content.json schema 校验失败：${content.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`]);
  }
  const questions = questionSetSchema.safeParse(input.questions);
  if (!questions.success) {
    return fail("SCHEMA_FAILED", [`questions.json schema 校验失败：${questions.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`]);
  }
  const consistencyIssues = validateSnapshotConsistency({ content: content.data, questions: questions.data });
  if (consistencyIssues.length > 0) return fail("SCHEMA_FAILED", consistencyIssues);

  // ---- 检查 2：结构关系一致性（schema 之外的自洽补充：每 Activity 至少有内容或绑定题）----
  const issues: string[] = [];
  for (const activity of content.data.activities) {
    if (activity.contentBlocks.length === 0 && activity.questionBindings.length === 0) {
      issues.push(`activity ${activity.id}: 既无内容块也无绑定题`);
    }
  }

  // ---- 检查 3（MVP 降级）：rule 题判定载荷非空白 ----
  for (const question of questions.data.questions) {
    if (question.type === "single-choice" || question.type === "multiple-choice") {
      if (question.choices.some((choice) => isBlank(choice.text))) issues.push(`question ${question.id}: choice 文本为空白`);
    }
    if (question.type === "short-answer" && question.accepted.values.some((value) => isBlank(value))) {
      issues.push(`question ${question.id}: accepted.values 含空白值`);
    }
  }

  // ---- 检查 4：teachingNorms 满足（弱启发式：关键词匹配；已知限制，spec §9.8#4）----
  const texts = collectTexts({ activities: content.data.activities }).map((text) => text.toLowerCase());
  const haystack = texts.join("\n");
  for (const section of input.teachingNorms.requiredContentSections) {
    if (!haystack.includes(section.toLowerCase())) {
      issues.push(`teachingNorms.requiredContentSections 未覆盖：${section}`);
    }
  }
  // Contract 必备板块的内容覆盖（spec §8.2#1：required section 必须有可识别证据）
  for (const section of input.learningDesign.contentPolicy.requiredSections) {
    if (!haystack.includes(section.toLowerCase())) {
      issues.push(`contentPolicy.requiredSections 未覆盖：${section}`);
    }
  }
  // ---- 检查 4（续）：已声明指标的负载校验（未声明指标不设默认限制，spec 2026-09-14 §8.2#3）----
  const metricCounts: Record<string, number> = {
    "vocabulary-entry-count": 0,
    "grammar-pattern-count": 0,
    "content-block-count": 0,
    "question-count": questions.data.questions.length
  };
  for (const activity of content.data.activities) {
    for (const block of activity.contentBlocks) {
      metricCounts["content-block-count"] += 1;
      if (block.type === "vocabulary-grid") metricCounts["vocabulary-entry-count"] += block.entries.length;
      if (block.type === "grammar-pattern") metricCounts["grammar-pattern-count"] += 1;
    }
  }
  for (const rule of input.teachingNorms.learningDesign.contentPolicy.loadRules) {
    const actual = metricCounts[rule.metric];
    if (actual === undefined || rule.maximum === null) continue; // 未知指标不可确定性计数；null = 声明但无上限
    if (actual > rule.maximum) {
      issues.push(`teachingNorms 负载超限：${rule.metric} ${actual} > 上限 ${rule.maximum}（${rule.unit}）`);
    }
  }

  // ---- 检查 5：边界禁用词表（blueprint.boundaries 进 prompt 约束由生成器负责；门内校验词表）----
  //     真实大纲把边界写成规则句：内容把一句禁令原样复述成声明是遵守边界，不算命中（disclaimer.ts）。
  const banned = input.bannedTerms ?? [];
  if (banned.length > 0) {
    for (const text of texts) {
      for (const term of banned) {
        if (term !== "" && boundaryHitsText(term, text)) {
          issues.push(`边界禁用词命中：${term}`);
        }
      }
    }
  }

  // ---- 检查 5b：Contract excludedSections —— 内容文本不得出现排除板块文字 ----
  //     字面禁止声明豁免与 adaptive 门共用（2026-10-11 先例）：仅 prose 段落与 summary 要点的独立字符串可豁免。
  for (const section of input.learningDesign.contentPolicy.excludedSections) {
    if (section === "") continue;
    const exclusionHaystack = content.data.activities
      .flatMap((activity) => [
        ...collectTexts({ ...activity, contentBlocks: [] }),
        ...activity.contentBlocks.flatMap((block) => {
          if (block.type === "prose") return block.paragraphs.map((paragraph) => exemptProhibition(paragraph, section));
          if (block.type === "summary") return block.points.map((point) => exemptProhibition(point, section));
          return collectTexts(block);
        })
      ])
      .join("\n")
      .toLowerCase();
    if (exclusionHaystack.includes(section.toLowerCase())) {
      issues.push(`contentPolicy.excludedSections 命中内容文本：${section}`);
    }
  }

  // ---- 检查 5c：assessment.relationshipPattern === "activity-end" 时全部绑定须为 activity-end ----
  if (input.learningDesign.assessment.relationshipPattern === "activity-end") {
    for (const activity of content.data.activities) {
      for (const binding of activity.questionBindings) {
        if (typeof binding.placement !== "string") {
          issues.push(`binding ${binding.bindingId}：契约声明 activity-end，出现 anchor 挂接`);
        }
      }
    }
  }

  // ---- 检查 6：高风险领域规则（MVP 空注册表=通过；留接口）----
  for (const checker of input.domainRuleCheckers ?? []) {
    issues.push(...checker({ content: content.data, questions: questions.data }));
  }

  // ---- 检查 7：summary 可生成 ----
  if (isBlank(input.summaryForNextVersion) || input.summaryForNextVersion.length > 4000) {
    issues.push("summaryForNextVersion 为空或超长（>4000）");
  }

  if (issues.length > 0) return fail("QUALITY_GATE_FAILED", issues);
  return { ok: true, gateVersion: QUALITY_GATE_VERSION, checkedAt, content: content.data, questions: questions.data };
}
