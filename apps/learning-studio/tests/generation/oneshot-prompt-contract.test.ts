import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "../../src/modules/generation/oneshot-version-generator.js";

/**
 * 提示词 ↔ Schema 契约锁定（2026-09-15 真实主链验收发现）：
 * OneShot 系统提示词必须枚举 contentSchema 的全部判别值与 QuestionBinding 的
 * 全部必填字段——否则真实模型自造 type/缺字段，输出必然被质量门以 SCHEMA_FAILED
 * 拒绝（Fake 生成器恰好合规，Fake 测试无法暴露该缺口）。
 */
describe("OneShot system prompt covers the content schema contract", () => {
  const BLOCK_TYPES = [
    "heading",
    "prose",
    "list",
    "table",
    "callout",
    "quote",
    "code",
    "formula",
    "image",
    "summary",
    "divider",
    "vocabulary-grid",
    "kana-grid",
    "grammar-pattern",
    "dialogue-table",
    "reading-passage"
  ];

  it("枚举全部 16 种 ContentBlock type", () => {
    for (const type of BLOCK_TYPES) {
      expect(SYSTEM_PROMPT, `提示词缺少板块类型 ${type}`).toContain(`"${type}"`);
    }
  });

  it("枚举 QuestionBinding 全部必填字段与 placement 两种形态", () => {
    for (const field of ["bindingId", "questionId", "placement", "required", "order"]) {
      expect(SYSTEM_PROMPT, `提示词缺少绑定字段 ${field}`).toContain(field);
    }
    expect(SYSTEM_PROMPT).toContain('"activity-end"');
    expect(SYSTEM_PROMPT).toContain("anchorBlockId");
  });

  it("枚举五种题型与公共必填字段、判定载荷字段", () => {
    for (const type of ["single-choice", "multiple-choice", "short-answer", "self-check", "recall-prompt"]) {
      expect(SYSTEM_PROMPT, `提示词缺少题型 ${type}`).toContain(type);
    }
    for (const field of ["feedback", "knowledgePointIds", "reviewable", "correctChoiceId", "correctChoiceIds", "accepted"]) {
      expect(SYSTEM_PROMPT, `提示词缺少题目字段 ${field}`).toContain(field);
    }
  });
});
