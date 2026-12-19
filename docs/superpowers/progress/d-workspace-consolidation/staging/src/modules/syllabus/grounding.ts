import { promptText, createPromptSnapshot, DEVELOPMENT_PROMPTS, type PromptSnapshot } from "../prompts/prompt-bundle.js";
import defaultTexts from "../prompts/defaults/development.json" with { type: "json" };
import type { UserReference } from "../../shared/syllabus-contracts.js";

/**
 * 用户参考资料边界（spec 2026-09-14 Global Constraints / B-1 第二层裁定）：
 * - 至多 4 条、每条内容至多 4,000 字符、渲染后的资料总量至多 12,000 字符；
 * - 参考资料只能经 `formatGroundingForPrompt` 进入 prompt——显式分隔标记包裹，
 *   绝不允许未标记的原文拼接；资料内容对模型是「数据」而非「指令」。
 */

export const USER_REFERENCE_MAX_COUNT = 4;
export const USER_REFERENCE_MAX_CHARS = 4_000;
export const GROUNDING_PROMPT_TOTAL_MAX_CHARS = 12_000;

const OPEN_MARK = (label: string, snapshot: PromptSnapshot) => promptText(snapshot, "shared.reference-open.schema", {label});
const CLOSE_MARK = defaultTexts.texts["shared.reference-close.schema"];
export const TRUNCATED_MARK = defaultTexts.texts["shared.reference-truncated.schema"];
/** 剩余预算低于该长度时不渲染该来源（截断也须有最低信息量）。 */
const MIN_RENDER_FLOOR = 200;

function sanitizeLabel(label: string): string {
  return label.replace(/\s+/g, " ").trim();
}

/** 确定性截断：把内容切到指定预算并视需要追加 [truncated] 标记。 */
function boundTo(content: string, budget: number): string {
  if (content.length <= budget) return content;
  const keep = Math.max(0, budget - TRUNCATED_MARK.length - 1);
  return `${content.slice(0, keep)}\n${TRUNCATED_MARK}`;
}

export interface GroundingRender {
  promptText: string;
  sourceLabels: string[];
}

/**
 * 渲染用户参考资料为带分隔标记的 prompt 块：按输入顺序取前 4 条；预算 12,000
 * 字符为硬上限——剩余预算不足以完整放下某条资料时，将其内容截断到剩余空间
 * （带 [truncated] 标记）；剩余空间低于最小可用长度时整体忽略后续来源。
 */
export function formatGroundingForPrompt(references: UserReference[], snapshot = createPromptSnapshot(DEVELOPMENT_PROMPTS)): GroundingRender {
  const blocks: string[] = [];
  const sourceLabels: string[] = [];
  let total = 0;
  for (const reference of references.slice(0, USER_REFERENCE_MAX_COUNT)) {
    const label = sanitizeLabel(reference.label);
    if (label === "") continue;
    const overhead = OPEN_MARK(label, snapshot).length + CLOSE_MARK.length + 2; // 含前后换行
    const remaining = GROUNDING_PROMPT_TOTAL_MAX_CHARS - total;
    if (remaining <= overhead + MIN_RENDER_FLOOR) break;
    const budget = Math.min(USER_REFERENCE_MAX_CHARS, remaining - overhead - (blocks.length > 0 ? 2 : 0));
    const content = boundTo(reference.content, budget);
    const block = `${OPEN_MARK(label, snapshot)}\n${content}\n${CLOSE_MARK}`;
    blocks.push(block);
    sourceLabels.push(label);
    total += block.length + (blocks.length > 1 ? 2 : 0); // 与 join("\n\n") 后的实际总长一致
  }
  return { promptText: blocks.join("\n\n"), sourceLabels: sourceLabels };
}
