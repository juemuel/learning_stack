import type { Question } from '../../shared/version-contracts.js';

const CANONICAL: readonly Question['type'][] = ['single-choice', 'multiple-choice', 'short-answer', 'self-check', 'recall-prompt'];
const PRECISE_ALIASES: Record<string, Question['type']> = { '单选题': 'single-choice', '多选题': 'multiple-choice', '简答题': 'short-answer' };
const LEGACY_CONTAINERS = new Set(['课后练习', '模拟考试']);

/** Read-time compatibility only: never rewrite an approved contract or expand explicit restrictions. */
export function resolveAssessmentQuestionFormats(formats: readonly string[]): Question['type'][] {
  const explicit: Question['type'][] = [];
  let hasContainer = false;
  for (const format of formats) {
    const canonical = CANONICAL.find(type => type === format) ?? (Object.hasOwn(PRECISE_ALIASES, format) ? PRECISE_ALIASES[format] : undefined);
    if (canonical) {
      if (!explicit.includes(canonical)) explicit.push(canonical);
    } else if (LEGACY_CONTAINERS.has(format)) {
      hasContainer = true;
    } else {
      // Unknown semantics cannot safely authorize any generated question type.
      return [];
    }
  }
  return explicit.length ? explicit : hasContainer ? ['single-choice', 'multiple-choice', 'short-answer'] : [];
}
