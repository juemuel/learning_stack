import { describe, expect, it } from "vitest";
import { normalizeCourseState } from "../../src/modules/catalog/normalize-course-state.js";
import type { LearningStatus } from "../../src/shared/api-contracts.js";

const SOURCE_PATH = "languages/japanese/jlpt-n5";
const COURSE_ID = "languages--japanese--jlpt-n5";

const expected: Record<string, LearningStatus> = {
  planned: "not-started",
  current: "in-progress",
  teaching: "in-progress",
  "waiting-confirmation": "in-progress",
  completed: "reviewing",
  "version-completed": "reviewing",
  reviewing: "reviewing",
  "needs-review": "needs-review",
  mastered: "mastered"
};

describe("normalizeCourseState", () => {
  it.each(Object.entries(expected))(
    "maps legacy status %s to %s on both course and version level",
    (raw, normalized) => {
      const result = normalizeCourseState(
        {
          course: "JLPT N5 日语渐进式学习课程",
          state: raw,
          currentVersion: "v1",
          versions: [{ id: "v1", title: "课程导学与学习方法", status: raw }]
        },
        SOURCE_PATH,
        COURSE_ID
      );

      expect(result.state?.status).toBe(normalized);
      expect(result.state?.versions[0]?.status).toBe(normalized);
      expect(result.warnings).toEqual([]);
    }
  );

  it("maps canonical statuses to themselves", () => {
    for (const status of ["not-started", "in-progress", "reviewing", "needs-review", "mastered"]) {
      const result = normalizeCourseState(
        { course: "C", state: status, versions: [{ id: "v1", status }] },
        SOURCE_PATH,
        COURSE_ID
      );
      expect(result.state?.status).toBe(status);
      expect(result.warnings).toEqual([]);
    }
  });

  it("maps an unknown course state to not-started with an UNKNOWN_STATUS warning", () => {
    const result = normalizeCourseState(
      { course: "从零实现一个渐进式区块链", state: "version-ready", versions: [{ id: "v1", status: "planned" }] },
      "bitcoin/v1_core_chain",
      "bitcoin--v1_core_chain"
    );

    expect(result.state?.status).toBe("not-started");
    expect(result.warnings).toEqual([
      {
        code: "UNKNOWN_STATUS",
        courseId: "bitcoin--v1_core_chain",
        path: "bitcoin/v1_core_chain",
        message: expect.stringContaining("version-ready")
      }
    ]);
  });

  it("maps an unknown version status to not-started with an UNKNOWN_STATUS warning", () => {
    const result = normalizeCourseState(
      { course: "C", state: "teaching", versions: [{ id: "v2", title: "T", status: "paused" }] },
      SOURCE_PATH,
      COURSE_ID
    );

    expect(result.state?.versions[0]?.status).toBe("not-started");
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({ code: "UNKNOWN_STATUS", courseId: COURSE_ID, path: SOURCE_PATH });
  });

  it("treats a missing status as not-started without warnings", () => {
    const result = normalizeCourseState(
      { course: "C", versions: [{ id: "v1", title: "T" }] },
      SOURCE_PATH,
      COURSE_ID
    );

    expect(result.state?.status).toBe("not-started");
    expect(result.state?.versions[0]?.status).toBe("not-started");
    expect(result.warnings).toEqual([]);
  });

  it("returns null state and INVALID_STATE_FILE for malformed input", () => {
    for (const malformed of [null, 42, "text", [], { course: "C", versions: "nope" }]) {
      const result = normalizeCourseState(malformed, SOURCE_PATH, COURSE_ID);
      expect(result.state).toBeNull();
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]).toMatchObject({
        code: "INVALID_STATE_FILE",
        courseId: COURSE_ID,
        path: SOURCE_PATH
      });
    }
  });

  it("falls back to courseId when the course title is missing", () => {
    const result = normalizeCourseState({ state: "teaching", versions: [] }, SOURCE_PATH, COURSE_ID);
    expect(result.state?.title).toBe(COURSE_ID);
  });

  it("falls back to the version id when a version title is missing", () => {
    const result = normalizeCourseState(
      { course: "C", state: "teaching", versions: [{ id: "v3", status: "planned" }] },
      SOURCE_PATH,
      COURSE_ID
    );
    expect(result.state?.versions[0]?.title).toBe("v3");
  });

  it("keeps referenced legacy html paths and tolerates null values (quant v1 shape)", () => {
    const result = normalizeCourseState(
      {
        course: "Quant 101",
        state: "teaching",
        currentVersion: "v1",
        versions: [
          {
            id: "v1",
            title: "价格数据获取",
            status: "teaching",
            learnMd: "v1-market-data/lecture-record.md",
            summaryMd: null,
            learnHtml: null,
            summaryHtml: null
          },
          { id: "v3", title: "单因子入门", status: "planned" }
        ]
      },
      "quant/quant-101",
      "quant--quant-101"
    );

    expect(result.state?.currentVersion).toBe("v1");
    expect(result.state?.versions[0]).toMatchObject({ id: "v1", learnHtml: undefined, summaryHtml: undefined });
    expect(result.state?.versions[1]).toMatchObject({ id: "v3", learnHtml: undefined, summaryHtml: undefined });
    expect(result.warnings).toEqual([]);
  });

  it("defaults currentVersion to null when absent", () => {
    const result = normalizeCourseState({ course: "C", state: "mastered", versions: [] }, SOURCE_PATH, COURSE_ID);
    expect(result.state?.currentVersion).toBeNull();
  });
});
