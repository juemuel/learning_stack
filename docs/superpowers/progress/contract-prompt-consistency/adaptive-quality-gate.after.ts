import { z } from "zod";
import { resolveAssessmentQuestionFormats } from "../syllabus/assessment-question-formats.js";
import { slotSchema, versionTeachingPlanSchema } from "../../shared/adaptive-contracts.js";
import { activitySchema, questionSchema, validateSnapshotConsistency } from "../../shared/version-contracts.js";
import type { ActivitySnapshot } from "../../shared/adaptive-contracts.js";
import type { ActivityContext, GeneratedActivity, GeneratedPlan, PlanContext } from "./adaptive-generator.js";

export const ADAPTIVE_GATE_VERSION = "adaptive-activity-v1";
export type GateResult<T> =
  | { ok: true; value: T; gateVersion: string; checkedAt: string; semantic: "passed" | "not-run" }
  | { ok: false; errorCode: "SCHEMA_FAILED" | "QUALITY_GATE_FAILED"; issues: string[] };
export type SemanticReviewer = (context: ActivityContext, payload: GeneratedActivity) => Promise<{ ok: boolean; issues: string[] }>;
const generatedPlanSchema = z.object({ slots: z.array(slotSchema).min(1).max(100), requiredCoverage: z.array(z.string().min(1)).min(1) }).strict();
const generatedActivitySchema = z.object({ activity: activitySchema, questions: z.array(questionSchema).max(500), coveredGoals: z.array(z.string().min(1)), teachingSummary: z.string().trim().min(1).max(20000) }).strict();
function failure(issues: string[], schema = false): GateResult<never> {
  return { ok: false, errorCode: schema ? "SCHEMA_FAILED" : "QUALITY_GATE_FAILED", issues };
}
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(texts);
  if (value && typeof value === "object") return Object.values(value).flatMap(texts);
  return [];
}
function unknownFields(raw: unknown, parsed: unknown): boolean {
  if (Array.isArray(raw) && Array.isArray(parsed)) return raw.some((item, index) => unknownFields(item, parsed[index]));
  if (raw && parsed && typeof raw === "object" && typeof parsed === "object") {
    return Object.entries(raw).some(([key, value]) => !(key in parsed) || unknownFields(value, (parsed as Record<string, unknown>)[key]));
  }
  return false;
}
/** Detect only answer-entry format examples, not the problem's stated cash parameters. */
function numericFormatRevealsAnswer(prompt: string, values: string[]): boolean {
  const answers = values.map(value => Number(value.trim())).filter(value => Number.isFinite(value));
  const patterns = [
    /(?:格式示例|格式范例|输入示例|答题示例)[：:\s“"（(]*([+-]?\d+(?:\.\d+)?)/gi,
    /(?:只输入(?:数字)?|仅输入(?:数字)?|保留.{0,8}小数|数字填写|数值填写)[^。！？\n]{0,35}(?:例如|比如|示例|如)[：:\s“"（(]*([+-]?\d+(?:\.\d+)?)/gi,
    /(?:format|digits only|numeric only|decimal places)[^.!?\n]{0,35}(?:e\.g\.|for example|example)[:\s"(]*([+-]?\d+(?:\.\d+)?)/gi
  ];
  return patterns.some(pattern => [...prompt.matchAll(pattern)].some(match => answers.includes(Number(match[1]))));
}
/** Fixed-token examples are leaks only when the whole displayed example is an accepted answer. */
function fixedTokenFormatRevealsAnswer(prompt: string, values: string[]): boolean {
  const pattern = /(?:格式(?:示例|范例|例如|比如|如)|输入示例|答题示例|(?:answer\s+)?format\s*(?:example|e\.g\.|for example))\s*[：:\s“"（(]*([^\n。！？;；“"”）)]+)/gi;
  return [...prompt.matchAll(pattern)].some(match => {
    const example = match[1]!.trim().replace(/[.!?]+$/, "").trim().replace(/^`([^`]+)`$/, "$1");
    return values.some(value => value.trim() === example);
  });
}
/** Remove only locally negated directives; a positive request elsewhere still requires explanation. */
function requestsExplanation(prompt: string): boolean {
  const affirmative = prompt
    .replace(/(?:不(?:需要|要求|要|用|必|需)?|无需|无须|勿)(?:写|作|给出)?(?:多余|额外|任何)?(?:的)?(?:解释|说明|推导)(?:理由|原因)?/g, "")
    .replace(/\b(?:do\s+not|don't|no\s+need\s+to|without|no)\s+(?:extra\s+|additional\s+)?(?:explain(?:ing)?|explanation|deriv(?:e|ation))(?:\s+(?:why|needed|required))?\b/gi, "");
  return /explain|why|解释|说明|推导|为什么/i.test(affirmative);
}
/** A fixed scalar currency result may have formatting aliases, not different numerical answers. */
function monetaryScalarAliasesDisagree(prompt: string, values: string[]): boolean {
  if (!/(现值|未来值|终值|余额|\bPV\b|\bFV\b|present value|future value|balance)/i.test(prompt)) return false;
  if (!/(计算|求|多少|calculate|how much)/i.test(prompt) || !/(保留\s*[0-9一二两三四五六七八九十]+\s*位小数|decimal places)/i.test(prompt)) return false;
  if (/(任意|任选|任一|分别|其中一个|多个|两个|区间|范围|多解|所有解|either|any one|multiple|range|interval)/i.test(prompt)) return false;
  const normalized = values.map(value => value.trim().replace(/\s*元$/, ""));
  if (!normalized.every(value => /^[+-]?\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)))) return false;
  return new Set(normalized.map(Number)).size > 1;
}
/** A narrow literal disclaimer exception; all other topic mentions remain strict. */
function exclusionHaystack(blocks: GeneratedActivity["activity"]["contentBlocks"], section: string): string {
  const escaped = section.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const prohibition = new RegExp("(^|[，。；！？\\n])\\s*(?:请勿用于|不得用于|不要用于)\\s*" + escaped + "(?=\\s*(?:[。；！？\\n]|$))", "g");
  const body = (text: string): string => {
    const lower = text.toLowerCase();
    // Quotation and explicit reversals are not independent prohibitions.
    if (/["'“”‘’「」《》]/.test(text) || /并非|不是|不要照做|不要遵守|以下规定|引用/.test(text)) return lower;
    return lower.replace(prohibition, "$1");
  };
  return texts(blocks.map(block => {
    if (block.type === "prose") return { ...block, paragraphs: block.paragraphs.map(body) };
    if (block.type === "summary") return { ...block, points: block.points.map(body) };
    return block;
  })).join("\n").toLowerCase();
}

export function validatePlan(context: PlanContext, output: unknown): GateResult<GeneratedPlan> {
  const parsed = generatedPlanSchema.safeParse(output);
  if (!parsed.success) return failure(parsed.error.issues.map(issue => issue.message), true);
  const payload = parsed.data;
  const plan = versionTeachingPlanSchema.safeParse({ ...payload, planId: "plan-0000000000000000", identity: context.identity, inputHash: "0".repeat(64), generatedAt: new Date().toISOString() });
  if (!plan.success) return failure(plan.error.issues.map(issue => issue.message));
  const issues: string[] = [];
  const blockMaximum = loadMaxima(context.learningDesign.contentPolicy.loadRules)["content-block-count"];
  if (blockMaximum != null && payload.slots.length > blockMaximum) issues.push("required slots exceed available content blocks");
  payload.slots.forEach((slot, index) => {
    if (slot.order !== index) issues.push("slot orders must be contiguous and linear");
    if (index > 0 && !slot.dependsOn.includes(payload.slots[index - 1]!.slotId)) issues.push("each slot must depend on its predecessor");
    if (slot.requiredCoverage.length === 0) issues.push("each required slot needs coverage");
    if (slot.requiredCoverage.some(goal => !payload.requiredCoverage.includes(goal))) issues.push("slot coverage is outside the plan");
  });
  if (!payload.requiredCoverage.includes(context.blueprint.learningGoal)) issues.push("missing blueprint goal coverage");
  for (const goal of payload.requiredCoverage) if (!payload.slots.some(slot => slot.requiredCoverage.includes(goal))) issues.push("unallocated goal: " + goal);
  for (const section of new Set([...context.learningDesign.contentPolicy.requiredSections, ...context.teachingNorms.requiredContentSections])) {
    if (!payload.slots.some(slot => slot.requiredSections.includes(section))) issues.push("unallocated section: " + section);
  }
  return issues.length ? failure(issues) : { ok: true, value: payload, gateVersion: ADAPTIVE_GATE_VERSION, checkedAt: new Date().toISOString(), semantic: "not-run" };
}
export function loadCounts(payloads: Array<Pick<GeneratedActivity, "activity" | "questions">>): Record<string, number> {
  const counts: Record<string, number> = { "content-block-count": 0, "question-count": 0, "vocabulary-entry-count": 0, "grammar-pattern-count": 0 };
  for (const payload of payloads) {
    counts["question-count"]! += payload.questions.length;
    for (const block of payload.activity.contentBlocks) {
      counts["content-block-count"]! += 1;
      if (block.type === "vocabulary-grid") counts["vocabulary-entry-count"]! += block.entries.length;
      if (block.type === "grammar-pattern") counts["grammar-pattern-count"]! += 1;
    }
  }
  return counts;
}
/** Duplicate rules are conjunctive: null never erases a finite, stricter maximum. */
export function loadMaxima(rules: PlanContext["learningDesign"]["contentPolicy"]["loadRules"]): Record<string, number | null> {
  const maxima: Record<string, number | null> = Object.create(null);
  for (const rule of rules) {
    const previous = maxima[rule.metric];
    if (previous === undefined || previous === null) maxima[rule.metric] = rule.maximum;
    else if (rule.maximum !== null) maxima[rule.metric] = Math.min(previous, rule.maximum);
  }
  return maxima;
}
/** Consumable budget for this candidate, after reserving one block per later required slot. */
export function remainingLoadBudget(context: PlanContext, published: Array<Pick<GeneratedActivity, "activity" | "questions">>, laterRequiredSlots = 0): Record<string, number | null> {
  const used = loadCounts(published);
  return Object.fromEntries(Object.entries(loadMaxima(context.learningDesign.contentPolicy.loadRules)).map(([metric, maximum]) => [metric, maximum === null ? null : maximum - (used[metric] ?? 0) - (metric === "content-block-count" ? laterRequiredSlots : 0)]));
}
export async function validateActivity(context: ActivityContext, output: unknown, options: {
  published?: Array<Pick<ActivitySnapshot, "activity" | "questions">>;
  semanticReviewer?: SemanticReviewer | null;
} = {}): Promise<GateResult<GeneratedActivity>> {
  const parsed = generatedActivitySchema.safeParse(output);
  if (!parsed.success) return failure(parsed.error.issues.map(issue => issue.message), true);
  if (unknownFields(output, parsed.data)) return failure(["unknown payload fields or answer leakage"], true);
  const payload = parsed.data;
  const activity = payload.activity;
  const published = options.published ?? [];
  const issues = validateSnapshotConsistency({ content: { activities: [...published.map(snapshot => snapshot.activity), activity] }, questions: { questions: [...published.flatMap(snapshot => snapshot.questions), ...payload.questions] } });
  if (activity.id !== context.slot.slotId) issues.push("activity must match current slot");
  if (!activity.contentBlocks.length) issues.push("activity needs a complete teaching segment");
  // Only an explicit frozen per-step obligation enables this presence check; optional diagrams do not.
  const requiresStructureTable = context.teachingNorms.interactionRules.some(rule =>
    /每步(?:\s*(?:必须|应|须)?包含结构关系表|[^。！？\n]*[，,]\s*(?:必须|应|须)?包含结构关系表)(?!\s*或)/.test(rule));
  if (requiresStructureTable && !activity.contentBlocks.some(block => block.type === "table")) issues.push("frozen interaction rule requires a structure table");

  if (activity.completionRule.type === "required-questions-correct" && !activity.questionBindings.some(binding => binding.required)) issues.push("required completion has no required question");
  const bound = new Set(activity.questionBindings.map(binding => binding.questionId));
  const localQuestions = new Set(payload.questions.map(question => question.id));
  if (payload.questions.some(question => !bound.has(question.id))) issues.push("unbound question");
  if (activity.questionBindings.some(binding => !localQuestions.has(binding.questionId))) issues.push("binding must reference a local question");
  const historicalBlocks = new Set(published.flatMap(snapshot => snapshot.activity.contentBlocks.map(block => block.blockId)));
  if (activity.contentBlocks.some(block => historicalBlocks.has(block.blockId))) issues.push("same-run duplicate blockId");
  if (context.slot.requiredCoverage.some(goal => !payload.coveredGoals.includes(goal)) || payload.coveredGoals.some(goal => !context.slot.requiredCoverage.includes(goal))) issues.push("candidate coverage must match slot scope");
  const haystack = texts(activity.contentBlocks).join("\n").toLowerCase();
  for (const section of context.slot.requiredSections) if (!haystack.includes(section.toLowerCase())) issues.push("missing slot section: " + section);
  for (const section of context.learningDesign.contentPolicy.excludedSections) if (section && exclusionHaystack(activity.contentBlocks, section).includes(section.toLowerCase())) issues.push("excluded section: " + section);
  const counts = loadCounts([payload]);
  const available = remainingLoadBudget(context, published, context.plan.slots.length - context.slot.order - 1);
  // Recheck against frozen policy/history, including historical inputs that predate reservations.
  for (const metric of new Set([...Object.keys(available), ...Object.keys(context.remainingLoadBudget)])) {
    const limits = [available[metric], context.remainingLoadBudget[metric]].filter((value): value is number => value != null);
    if (limits.length && counts[metric] !== undefined && counts[metric]! > Math.min(...limits)) issues.push("cumulative load exceeded: " + metric);
  }
  const allowedQuestionFormats = resolveAssessmentQuestionFormats(context.learningDesign.assessment.formats);
  for (const question of payload.questions) {
    if (!allowedQuestionFormats.includes(question.type)) issues.push("undeclared question format");
    if (question.type === "short-answer") {
      if (monetaryScalarAliasesDisagree(question.prompt, question.accepted.values)) issues.push("monetary scalar answer aliases disagree");
      if (numericFormatRevealsAnswer(question.prompt, question.accepted.values)) issues.push("numeric format example reveals accepted answer");
      if (fixedTokenFormatRevealsAnswer(question.prompt, question.accepted.values)) issues.push("answer format example reveals accepted answer");
      const required = activity.questionBindings.some(binding => binding.questionId === question.id && binding.required);
      if (required && question.aiEnhanceFeedback) issues.push("required adaptive short answers must be rule judged");
      if (question.accepted.values.some(value => !value.trim() || (requestsExplanation(question.prompt) && (value.trim().length < 8 || (/[a-z]/i.test(value) && value.trim().split(/\s+/).length < 4))))) issues.push("accepted answer is empty or a bare keyword for explanation");
    }
    if ((question.type === "single-choice" || question.type === "multiple-choice") && question.choices.some(choice => !choice.text.trim())) issues.push("blank choice");
  }
  if (context.learningDesign.assessment.relationshipPattern === "activity-end" && activity.questionBindings.some(binding => typeof binding.placement !== "string")) issues.push("assessment requires activity-end binding");
  if (issues.length) return failure(issues);
  if (options.semanticReviewer) {
    const reviewed = await options.semanticReviewer(context, payload);
    if (!reviewed.ok) return failure(reviewed.issues);
  }
  return { ok: true, value: payload, gateVersion: ADAPTIVE_GATE_VERSION, checkedAt: new Date().toISOString(), semantic: options.semanticReviewer ? "passed" : "not-run" };
}
