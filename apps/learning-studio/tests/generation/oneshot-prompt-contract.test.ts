import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT } from "../../src/modules/generation/oneshot-version-generator.js";
import { JUDGE_SYSTEM_PROMPT } from "../../src/modules/learning/answer-judge.js";
import { ACCEPTED_PROMPTS, DEVELOPMENT_PROMPTS } from "../../src/modules/prompts/prompt-bundle.js";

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

  it("id 格式规则覆盖 knowledgePointIds（schema 强制 stableId；2026-12-20 真实主链验收 SCHEMA_FAILED）", () => {
    // 真实模型把中文知识点名称写进 knowledgePointIds → questions.json schema 校验整体失败。
    // 逐 Activity 路径（activity-editor / final-checklist）早已声明「所有稳定 ID 包括
    // knowledgePointIds」，兼容路径 version-content 的规则当时漏了这一项。
    const rule = SYSTEM_PROMPT.split("\n").find((line) => line.startsWith("所有 id（"));
    expect(rule, "缺少 id 格式规则行").toBeDefined();
    expect(rule).toContain("knowledgePointIds 的每一项");
    expect(rule).toContain("[A-Za-z0-9._:-]");
    expect(SYSTEM_PROMPT).toContain("knowledgePointIds 填知识点 id");
  });

  it("accepted 与 development 两份内置包的 version-content id 规则同步", () => {
    for (const [name, bundle] of [["accepted", ACCEPTED_PROMPTS], ["development", DEVELOPMENT_PROMPTS]] as const) {
      expect(bundle.texts["version-content.system.guidance"], name).toContain("knowledgePointIds 的每一项");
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
