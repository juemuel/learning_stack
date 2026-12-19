import type { Question } from "./version-contracts.js";

/** 学习/复习视图：脱敏题目 = 允许清单字段（判定载荷与反馈永不外发，spec §14.4）。 */
export interface SanitizedQuestion {
  id: string;
  type: string;
  prompt: string;
  knowledgePointIds: string[];
  reviewable: boolean;
  choices?: Array<{ id: string; text: string }>;
  rubric?: string[];
  hints?: string[];
}

export type JudgedResult = "correct" | "incorrect" | "self-checked" | "recalled";

/** 服务端判定（spec §7.4/§14.4）：rule 题确定性判定；self-check/recall 自评不判对错。 */
export function judgeAnswer(question: Question, answer: unknown): JudgedResult {
  switch (question.type) {
    case "single-choice":
      return answer === question.correctChoiceId ? "correct" : "incorrect";
    case "multiple-choice": {
      const submitted = Array.isArray(answer) ? (answer as unknown[]).map(String).sort() : [];
      const expected = [...question.correctChoiceIds].sort();
      return submitted.length === expected.length && submitted.every((value, index) => value === expected[index])
        ? "correct"
        : "incorrect";
    }
    case "short-answer": {
      if (typeof answer !== "string") return "incorrect";
      const normalize = (value: string): string => {
        if (question.accepted.normalize === "trim") return value.trim();
        if (question.accepted.normalize === "trim-lower") return value.trim().toLowerCase();
        return value;
      };
      return question.accepted.values.some((value) => normalize(value) === normalize(answer)) ? "correct" : "incorrect";
    }
    case "self-check":
      return "self-checked";
    case "recall-prompt":
      return "recalled";
  }
}

/** 学习端脱敏题目（spec §14.4）：feedback 与判定载荷（正确答案/accepted）只留服务端。 */
export function sanitizeQuestion(question: Question): SanitizedQuestion {
  const base: SanitizedQuestion = {
    id: question.id,
    type: question.type,
    prompt: question.prompt,
    knowledgePointIds: question.knowledgePointIds,
    reviewable: question.reviewable
  };
  if (question.type === "single-choice" || question.type === "multiple-choice") {
    return { ...base, choices: question.choices };
  }
  if (question.type === "self-check") return { ...base, rubric: question.rubric };
  if (question.type === "recall-prompt") return { ...base, hints: question.hints };
  return base; // short-answer：accepted 与 aiEnhanceFeedback 均不外发
}
