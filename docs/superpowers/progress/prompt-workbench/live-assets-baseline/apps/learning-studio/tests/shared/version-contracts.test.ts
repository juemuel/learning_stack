import { describe, expect, it } from "vitest";
import {
  questionSchema,
  validateSnapshotConsistency,
  versionSnapshotContentSchema,
  versionSnapshotManifestSchema,
  questionSetSchema,
  type Activity,
  type Question,
  type VersionSnapshotManifest
} from "../../src/shared/version-contracts.js";

// ---- 测试工厂：合法最小快照，按用例覆写制造反例 ----

function makeManifest(overrides: Partial<VersionSnapshotManifest["metadata"]> = {}): VersionSnapshotManifest {
  return {
    schemaVersion: 1,
    metadata: {
      snapshotId: "snap-0123456789abcdef",
      courseId: "c0123456789abcdef",
      syllabusRevisionId: "syl-0123456789abcdef",
      versionBlueprintId: "v1",
      generatorStrategy: "fake-v1",
      generatedAt: "2026-09-05T00:00:00.000Z",
      validation: { status: "valid", gateVersion: "sb-mvp-1", checkedAt: "2026-09-05T00:00:01.000Z" },
      summaryForNextVersion: "已完成五十音入门。",
      ...overrides
    },
    attempt: { attemptNo: 1, eventId: "evt-1", key: "idem-key-1", requestHash: "hash-1" },
    contentSha256: "a".repeat(64),
    questionsSha256: "b".repeat(64)
  };
}

function makeRuleQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    prompt: "「あ」的罗马字是？",
    feedback: { correct: "正确。", incorrect: "再想想。" },
    knowledgePointIds: ["kana-a"],
    reviewable: true,
    type: "single-choice",
    choices: [
      { id: "c1", text: "a" },
      { id: "c2", text: "i" }
    ],
    correctChoiceId: "c1",
    ...overrides
  } as Question;
}

function makeSelfCheckQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "q2",
    prompt: "跟读并自评是否读准。",
    feedback: { correct: "继续保持。", incorrect: "多听几遍原音。" },
    knowledgePointIds: [],
    reviewable: false,
    type: "self-check",
    rubric: ["假名发音清晰", "语调自然"],
    ...overrides
  } as Question;
}

function makeActivity(overrides: Partial<Activity> = {}): Activity {
  return {
    id: "v1-step-1",
    title: "认假名",
    kind: "orientation",
    purpose: "建立对五十音的整体认知",
    contentBlocks: [{ type: "prose", blockId: "blk-1", paragraphs: ["五十音是日语的字母表。"] }],
    questionBindings: [],
    completionRule: { type: "content-read" },
    ...overrides
  } as Activity;
}

function makeValidSnapshot() {
  const questions = { questions: [makeRuleQuestion(), makeSelfCheckQuestion()] };
  const content = {
    activities: [
      makeActivity({
        id: "v1-step-1",
        completionRule: { type: "content-read" },
        questionBindings: [
          { bindingId: "bd-1", questionId: "q2", placement: "activity-end", required: false, order: 0 }
        ]
      }),
      makeActivity({
        id: "v1-step-2",
        title: "假名小测",
        kind: "vocabulary",
        completionRule: { type: "required-questions-correct" },
        contentBlocks: [
          { type: "heading", blockId: "blk-2", level: 2, text: "小测" },
          { type: "prose", blockId: "blk-3", paragraphs: ["作答下面的题。"] }
        ],
        questionBindings: [
          { bindingId: "bd-2", questionId: "q1", placement: "activity-end", required: true, order: 0 }
        ]
      })
    ]
  };
  return { manifest: makeManifest(), content, questions };
}

// ---- zod schema：正例 ----

describe("version-contracts（SB-1：VersionSnapshot 契约，spec §7）", () => {
  it("合法最小快照（manifest/content/questions）全部通过 schema", () => {
    const snapshot = makeValidSnapshot();
    expect(versionSnapshotManifestSchema.parse(snapshot.manifest)).toEqual(snapshot.manifest);
    expect(versionSnapshotContentSchema.parse(snapshot.content)).toEqual(snapshot.content);
    expect(questionSetSchema.parse(snapshot.questions)).toEqual(snapshot.questions);
  });

  it("manifest 反例：snapshotId 形态 / schemaVersion / sha256 / 时间格式 / 蓝图 id 全部拒绝", () => {
    expect(versionSnapshotManifestSchema.safeParse(makeManifest({ snapshotId: "snap-short" })).success).toBe(false);
    expect(versionSnapshotManifestSchema.safeParse(makeManifest({ snapshotId: "abc-0123456789abcdef" })).success).toBe(false);
    expect(versionSnapshotManifestSchema.safeParse({ ...makeManifest(), schemaVersion: 2 }).success).toBe(false);
    expect(versionSnapshotManifestSchema.safeParse({ ...makeManifest(), contentSha256: "nothex" }).success).toBe(false);
    expect(versionSnapshotManifestSchema.safeParse(makeManifest({ generatedAt: "2026/09/05" })).success).toBe(false);
    expect(versionSnapshotManifestSchema.safeParse(makeManifest({ versionBlueprintId: "V 1" })).success).toBe(false);
    expect(
      versionSnapshotManifestSchema.safeParse(makeManifest({ validation: { status: "pending", gateVersion: "x", checkedAt: "2026-09-05T00:00:00.000Z" } }))
        .success
    ).toBe(false);
  });

  it("Question 封闭联合：未知题型拒绝；correctChoiceId/Ids 必须落在 choices 且 choices id 不重复", () => {
    expect(questionSchema.safeParse(makeRuleQuestion({ type: "essay" as never })).success).toBe(false);
    expect(questionSchema.safeParse(makeRuleQuestion({ correctChoiceId: "c9" })).success).toBe(false);
    expect(
      questionSchema.safeParse(
        makeRuleQuestion({
          type: "multiple-choice",
          correctChoiceIds: ["c1", "c9"]
        })
      ).success
    ).toBe(false);
    expect(
      questionSchema.safeParse({
        ...makeRuleQuestion(),
        type: "multiple-choice",
        correctChoiceIds: ["c1", "c1"]
      }).success
    ).toBe(false);
    // short-answer：accepted.values 非空由 schema 强制
    expect(
      questionSchema.safeParse({
        id: "q3",
        prompt: "请写出「あ」。",
        feedback: { correct: "对", incorrect: "不对" },
        knowledgePointIds: [],
        reviewable: true,
        type: "short-answer",
        accepted: { normalize: "trim-lower", values: [] },
        aiEnhanceFeedback: false
      }).success
    ).toBe(false);
  });

  it("completionRule 三种合法；未知 type 拒绝", () => {
    expect(versionSnapshotContentSchema.safeParse({ activities: [makeActivity({ completionRule: { type: "quiz-pass" } as never })] }).success).toBe(false);
    expect(versionSnapshotContentSchema.safeParse({ activities: [makeActivity()] })).toMatchObject({ success: true });
  });
});

// ---- 结构自洽校验器（生成器与质量门共用；spec §7.2/§7.5/§9.8#2）----

describe("validateSnapshotConsistency（SB-1：自洽规则）", () => {
  it("合法快照返回空 issue 列表", () => {
    expect(validateSnapshotConsistency(makeValidSnapshot())).toEqual([]);
  });

  it("binding.questionId 不在本快照 questions.json → issue", () => {
    const snapshot = makeValidSnapshot();
    snapshot.content.activities[1]!.questionBindings[0]!.questionId = "q-missing";
    expect(validateSnapshotConsistency(snapshot)).toEqual([
      expect.stringContaining("bd-2")
    ]);
  });

  it("required binding 挂 self-check（非 rule 判定题）→ issue", () => {
    const snapshot = makeValidSnapshot();
    snapshot.content.activities[1]!.questionBindings[0]!.questionId = "q2"; // self-check
    const issues = validateSnapshotConsistency(snapshot);
    expect(issues).toEqual([expect.stringContaining("required")]);
  });

  it("含 required binding 的 Activity completionRule 不是 required-questions-correct → issue", () => {
    const snapshot = makeValidSnapshot();
    snapshot.content.activities[1]!.completionRule = { type: "content-read" };
    expect(validateSnapshotConsistency(snapshot)).toEqual([expect.stringContaining("v1-step-2")]);
  });

  it("anchorBlockId 不指向本 Activity 内 blockId → issue", () => {
    const snapshot = makeValidSnapshot();
    snapshot.content.activities[1]!.questionBindings[0]!.placement = { anchorBlockId: "blk-other" };
    expect(validateSnapshotConsistency(snapshot)).toEqual([expect.stringContaining("blk-other")]);
  });

  it("跨 Activity 重复 bindingId / 重复 activityId / 重复 questionId → issue", () => {
    const dupBinding = makeValidSnapshot();
    dupBinding.content.activities[0]!.questionBindings[0]!.bindingId = "bd-2";
    expect(validateSnapshotConsistency(dupBinding)).toEqual([expect.stringContaining("bd-2")]);

    const dupActivity = makeValidSnapshot();
    dupActivity.content.activities[1]!.id = "v1-step-1";
    expect(validateSnapshotConsistency(dupActivity)).toEqual([expect.stringContaining("v1-step-1")]);

    const dupQuestion = makeValidSnapshot();
    // 构造纯重复：questions[1] 换成 id q1 的 rule 题副本，bd-1 引用同步改指 q1（保持引用闭合）
    dupQuestion.questions.questions[1] = makeRuleQuestion({ id: "q1", prompt: "重复 id 的题" });
    dupQuestion.content.activities[0]!.questionBindings[0]!.questionId = "q1";
    expect(validateSnapshotConsistency(dupQuestion)).toEqual([expect.stringContaining("duplicate questionId")]);
  });
});
