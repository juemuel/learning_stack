import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "../../src/modules/generation/oneshot-version-generator.js";
import { JUDGE_SYSTEM_PROMPT } from "../../src/modules/learning/answer-judge.js";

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

describe("提示词使用引导（2026-09-22 activity teaching page；只增不删）", () => {
  it("SYSTEM_PROMPT 含锚点题与 aiEnhanceFeedback 引导", () => {
    expect(SYSTEM_PROMPT).toContain("需要立即回忆");
    expect(SYSTEM_PROMPT).toContain("anchorBlockId");
    expect(SYSTEM_PROMPT).toContain("aiEnhanceFeedback");
    expect(SYSTEM_PROMPT).toContain("引导思考方向");
  });
});

describe("JUDGE_SYSTEM_PROMPT 契约锁定（AI 语义判定）", () => {
  it("锁定判定角色、输出契约与教练式反馈要求", () => {
    // 裁判角色与语义等价口径
    expect(JUDGE_SYSTEM_PROMPT).toContain("简答题裁判");
    expect(JUDGE_SYSTEM_PROMPT).toContain("语义判定");
    expect(JUDGE_SYSTEM_PROMPT).toContain("等价");
    // 输出契约：单 JSON、verdict 枚举、feedback ≤2000
    expect(JUDGE_SYSTEM_PROMPT).toContain('"verdict":"correct"|"incorrect"');
    expect(JUDGE_SYSTEM_PROMPT).toContain("2000");
    expect(JUDGE_SYSTEM_PROMPT).toContain("无围栏");
    // 教练式反馈三要素 + 语言风格
    expect(JUDGE_SYSTEM_PROMPT).toContain("对的部分");
    expect(JUDGE_SYSTEM_PROMPT).toContain("标准表述");
    expect(JUDGE_SYSTEM_PROMPT).toContain("语言风格");
    // 不给对话钩子（单轮判定，不反问）
    expect(JUDGE_SYSTEM_PROMPT).toContain("不反问");
  });
});
