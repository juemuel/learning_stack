/**
 * 质量门的字面声明豁免（adaptive 与整版两条质量门共用；全部是确定性词面规则，
 * 不是自然语言否定或语义审查——未知句式一律保守拒绝）。
 */

/**
 * 排除项的禁止声明豁免（2026-10-11「排除项否定声明误报修复」）。
 * 只豁免「请勿用于 / 不得用于 / 不要用于 + 完整排除项」且紧接句末的这一个独立禁止声明：
 * 把它从该排除项的词面检测中去掉。带引号、引用或明确反转引导的字符串不豁免；
 * 同一字符串里其他肯定提及照常命中。返回小写文本，供词面 includes 检测。
 */
export function exemptProhibition(text: string, section: string): string {
  const escaped = section.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const prohibition = new RegExp("(^|[，。；！？\\n])\\s*(?:请勿用于|不得用于|不要用于)\\s*" + escaped + "(?=\\s*(?:[。；！？\\n]|$))", "g");
  const lower = text.toLowerCase();
  // Quotation and explicit reversals are not independent prohibitions.
  if (/["'“”‘’「」《》]/.test(text) || /并非|不是|不要照做|不要遵守|以下规定|引用/.test(text)) return lower;
  return lower.replace(prohibition, "$1");
}

/** 句子式条目（含句读）：真实大纲把 blueprint.boundaries 写成写给课程的规则句，而不是词条。 */
function isRuleStatement(term: string): boolean {
  return /[，。；！？]/.test(term);
}

const QUOTED = /["'“”‘’「」《》]/;
const REVERSAL_LEAD = /并非|不是|不对|有误|错误|违反|不要照做|不要遵守|以下规定|引用/;
const BOUNDED_BEFORE = /[\s，。；！？：、）)】]$/;
const BOUNDED_AFTER = /^[\s。；！？）)】]/;

/**
 * 边界规则句的整句复述不算越界（2026-12-20 真实主链验收：v2 把安全边界句
 * 「…不提供任何实际裸眼观测或仪器使用指导。」原样写成提示，被检查 5 以
 * 「边界禁用词命中」误拒）。设计口径是「边界不被越界」；内容复述一条禁令是在遵守它。
 * 仅当同时满足以下条件时豁免这一次出现：条目是句子式 ∧ 所在字符串不带引号
 * ∧ 出现位置之前是句读或文本边界 ∧ 出现位置之后是句读、文本边界，或条目自身以句末标点收尾
 * （整句已完整复述，其后可接补充提醒）∧ 同一字符串内其前没有反转引导。
 * 词条式边界（如「实盘交易」）保持逐字严格；任何一次不满足豁免的出现都算命中。
 */
export function boundaryHitsText(term: string, text: string): boolean {
  const haystack = text.toLowerCase();
  const needle = term.toLowerCase();
  let index = haystack.indexOf(needle);
  if (index === -1) return false;
  if (!isRuleStatement(term) || QUOTED.test(text)) return true;
  const endsSentence = /[。！？；]$/.test(needle);
  while (index !== -1) {
    const before = haystack.slice(0, index);
    const after = haystack.slice(index + needle.length);
    const bounded = (before === "" || BOUNDED_BEFORE.test(before)) && (after === "" || endsSentence || BOUNDED_AFTER.test(after));
    if (!bounded || REVERSAL_LEAD.test(before.slice(-16))) return true;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return false;
}
