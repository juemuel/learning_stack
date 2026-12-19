import { describe, expect, it } from "vitest";
import { courseIdFromKey, newCourseId, newSyllabusRevisionId } from "../../src/modules/syllabus/ids.js";
import {
  activateBodySchema,
  boundariesSchema,
  fineTuneBodySchema,
  fineTuneRequestStampSchema,
  generateOutlineBodySchema,
  syllabusCurrentPointerSchema,
  syllabusDraftSchema,
  syllabusManifestSchema,
  syllabusRevisionContentSchema,
  versionBlueprintListSchema
} from "../../src/modules/syllabus/syllabus-schema.js";

const blueprints = [
  {
    id: "v1",
    title: "平假名基础",
    introduction: "认识平假名的由来与发音。",
    learningGoal: "能读能写 46 个平假名。",
    scope: "平假名清音与基本拗音。",
    estimatedStudyTime: "约 3–4 课时",
    boundaries: { professional: [], safety: [], copyright: [] }
  },
  {
    id: "v2",
    title: "自我介绍",
    introduction: "用所学假名做口头自我介绍。",
    learningGoal: "能完成两句自我介绍。",
    scope: "问候语与简单句。",
    estimatedStudyTime: "约 2 课时",
    boundaries: { professional: [], safety: [], copyright: [] }
  }
];

describe("ids", () => {
  it("courseIdFromKey 确定性且符合 slug 字符集", () => {
    const a = courseIdFromKey("k-1");
    const b = courseIdFromKey("k-1");
    expect(a).toBe(b);
    expect(a).toMatch(/^c[a-z0-9]+$/);
    expect(courseIdFromKey("k-1")).not.toBe(courseIdFromKey("k-2"));
  });
  it("newCourseId / newSyllabusRevisionId 符合各自格式", () => {
    expect(newCourseId()).toMatch(/^c[a-z0-9]{16}$/);
    expect(newSyllabusRevisionId()).toMatch(/^syl-[a-z0-9]{16}$/);
    expect(newCourseId()).not.toBe(newCourseId());
    expect(newSyllabusRevisionId()).not.toBe(newSyllabusRevisionId());
  });
});

describe("syllabus schemas", () => {
  it("versionBlueprintListSchema 接受合法蓝图列表", () => {
    expect(versionBlueprintListSchema.safeParse(blueprints).success).toBe(true);
  });
  it("版本 id 重复被拒", () => {
    const dup = [blueprints[0], { ...blueprints[1], id: "v1" }];
    const result = versionBlueprintListSchema.safeParse(dup);
    expect(result.success).toBe(false);
  });
  it("版本 id 字符集违规被拒（冒号/大写不通过）", () => {
    const bad = [{ ...blueprints[0], id: "V1" }];
    expect(versionBlueprintListSchema.safeParse(bad).success).toBe(false);
    const bad2 = [{ ...blueprints[0], id: "v:1" }];
    expect(versionBlueprintListSchema.safeParse(bad2).success).toBe(false);
  });
  it("boundaries 必须是三数组", () => {
    const ok = boundariesSchema.safeParse({ professional: ["a"], safety: [], copyright: [] });
    expect(ok.success).toBe(true);
    const no = boundariesSchema.safeParse({ professional: "a", safety: [], copyright: [] });
    expect(no.success).toBe(false);
  });

  const content = {
    description: "从零学会日语五十音与简单交流。",
    userBrief: "我想学日语五十音和自我介绍",
    teachingNorms: {
      languageStyle: "简体中文讲解，保留假名原文",
      perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
      interactionRules: ["先给正文再给练习最后解析"],
      requiredContentSections: ["讲解正文", "示例", "小练习"]
    },
    versionBlueprints: blueprints
  };

  it("syllabusDraftSchema 接受合法草稿并约束 draftRevision；lastRequest 可选且有约束", () => {
    const draft = { courseId: "cabc", title: "日语入门", ...content, draftRevision: 0, updatedAt: "2026-09-03T00:00:00.000Z" };
    const ok = syllabusDraftSchema.safeParse(draft);
    expect(ok.success).toBe(true);
    const bad = syllabusDraftSchema.safeParse({ ...draft, draftRevision: -1 });
    expect(bad.success).toBe(false);
    const noCourse = syllabusDraftSchema.safeParse({ ...draft, courseId: "bad:id" });
    expect(noCourse.success).toBe(false);

    const stamped = { ...draft, lastRequest: { key: "tune-key-1", requestHash: "1".repeat(64) } };
    expect(syllabusDraftSchema.safeParse(stamped).success).toBe(true);
    expect(syllabusDraftSchema.safeParse({ ...stamped, lastRequest: { key: "", requestHash: "1".repeat(64) } }).success).toBe(false);
    expect(syllabusDraftSchema.safeParse({ ...stamped, lastRequest: { key: "k", requestHash: 42 } }).success).toBe(false);
    expect(fineTuneRequestStampSchema.safeParse({ key: "k", requestHash: "h".repeat(64) }).success).toBe(true);
  });

  it("syllabusRevisionContentSchema 与 activation/pointer/manifest schema 约束", () => {
    expect(syllabusRevisionContentSchema.safeParse(content).success).toBe(true);

    const activation = {
      eventId: "evt-1",
      key: "key-1",
      requestHash: "0".repeat(64),
      targetSyllabusRevisionId: "syl-0123456789abcdef"
    };
    expect(syllabusManifestSchema.safeParse({
      schemaVersion: 1,
      revisionId: "rev-1",
      syllabusRevisionId: activation.targetSyllabusRevisionId,
      revisionNumber: 1,
      courseId: "cabc",
      courseTitle: "日语入门",
      activation,
      baseSyllabusRevisionId: null,
      activatedAt: "2026-09-03T00:00:00.000Z",
      contentSha256: "0".repeat(64)
    }).success).toBe(true);

    expect(syllabusCurrentPointerSchema.safeParse({ syllabusRevisionId: null, revisionNumber: null, activation: null }).success).toBe(true);
    expect(syllabusCurrentPointerSchema.safeParse({ syllabusRevisionId: activation.targetSyllabusRevisionId, revisionNumber: 1, activation }).success).toBe(true);

    expect(syllabusManifestSchema.safeParse({ schemaVersion: 2 }).success).toBe(false);
    expect(syllabusManifestSchema.safeParse({
      schemaVersion: 1,
      revisionId: "rev-1",
      syllabusRevisionId: "not-a-syl-id",
      revisionNumber: 1,
      courseId: "cabc",
      courseTitle: "日语入门",
      activation,
      baseSyllabusRevisionId: null,
      activatedAt: "2026-09-03T00:00:00.000Z",
      contentSha256: "zz".repeat(32)
    }).success).toBe(false);
  });

  it("请求体 schema 约束", () => {
    expect(generateOutlineBodySchema.safeParse({ userBrief: "我想学日语" }).success).toBe(true);
    expect(generateOutlineBodySchema.safeParse({ userBrief: "   " }).success).toBe(false);
    expect(fineTuneBodySchema.safeParse({ feedback: "再多一点口语", expectedDraftRevision: 2 }).success).toBe(true);
    expect(fineTuneBodySchema.safeParse({ feedback: "", expectedDraftRevision: 2 }).success).toBe(false);
    expect(activateBodySchema.safeParse({ expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }).success).toBe(true);
    expect(activateBodySchema.safeParse({ expectedCurrentSyllabusRevisionId: "syl-0123456789abcdef", expectedDraftRevision: 0 }).success).toBe(true);
  });
});
