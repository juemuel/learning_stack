import { describe, expect, it } from "vitest";
import { courseDraftSchema, createCourseInputSchema, parseCourseId } from "../../src/modules/authoring/draft-schema.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

// A stored draft ALWAYS carries an explicit content key on every lesson
// (null = unmounted). Fixtures below include content: null where applicable.
const validDraft: CourseDraft = {
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [
    { id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: null }] }
  ],
  draftRevision: 1,
  createdByIdempotency: { key: "k1", requestHash: "h1" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("parseCourseId", () => {
  it("accepts the spec §3.3 author slug charset (lowercase letters, digits, hyphens)", () => {
    expect(parseCourseId("my-course-2")).toBe("my-course-2");
    expect(parseCourseId("jlpt-n5")).toBe("jlpt-n5");
    expect(parseCourseId("m1--l1")).toBe("m1--l1");
  });
  it("rejects invalid slugs including underscores", () => {
    for (const bad of ["", "-lead", "UPPER", "has space", "a/b", "a.", "bitcoin--v1_core_chain", "my_course"]) {
      expect(() => parseCourseId(bad)).toThrow();
    }
  });
});

describe("courseDraftSchema", () => {
  it("parses a valid draft", () => {
    expect(courseDraftSchema.safeParse(validDraft).success).toBe(true);
  });
  it("rejects duplicate lesson ids across modules", () => {
    const dup: CourseDraft = {
      ...validDraft,
      modules: [
        { id: "m1", title: "M1", lessons: [{ id: "l", title: "L1", content: null }] },
        { id: "m2", title: "M2", lessons: [{ id: "l", title: "L2", content: null }] }
      ]
    };
    expect(courseDraftSchema.safeParse(dup).success).toBe(false);
  });
  it("rejects a draft whose lesson omits the content key entirely", () => {
    const missingContent = {
      ...validDraft,
      modules: [{ id: "m1", title: "M1", lessons: [{ id: "l1", title: "L1" }] }]
    };
    expect(courseDraftSchema.safeParse(missingContent).success).toBe(false);
  });
  it("accepts legacy-html content with a lessons/ file path", () => {
    const withLegacy: CourseDraft = {
      ...validDraft,
      modules: [
        {
          id: "m1",
          title: "M",
          lessons: [{ id: "m1--l1", title: "L", content: { type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" } }]
        }
      ]
    };
    expect(courseDraftSchema.safeParse(withLegacy).success).toBe(true);
  });
});

describe("createCourseInputSchema", () => {
  it("accepts a skeleton whose lessons omit content (mounting comes later)", () => {
    const skeleton = {
      id: "my-course",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L", goal: "" }] }]
    };
    expect(createCourseInputSchema.safeParse(skeleton).success).toBe(true);
  });
  it("rejects an invalid course id slug", () => {
    const bad = {
      id: "my_course",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: []
    };
    expect(createCourseInputSchema.safeParse(bad).success).toBe(false);
  });
});
