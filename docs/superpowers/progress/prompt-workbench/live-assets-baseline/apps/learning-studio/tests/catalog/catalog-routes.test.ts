import { describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import type { CatalogSnapshot, CourseCatalog, CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";

const SNAPSHOT: CatalogSnapshot = {
  courses: [
    {
      id: "languages--japanese--jlpt-n5",
      title: "JLPT N5 日语渐进式学习课程",
      sourcePath: "languages/japanese/jlpt-n5",
      status: "in-progress",
      currentVersion: "v1",
      legacyAssets: [{ id: "progress-1", kind: "progress", label: "JLPT N5 · 学习进度" }],
      versions: [
        {
          id: "v1",
          title: "课程导学与学习方法",
          status: "reviewing",
          legacyAssets: [
            { id: "asset-1", kind: "lesson", label: "JLPT N5 V1 学习记录", versionId: "v1" },
            { id: "asset-2", kind: "summary", label: "JLPT N5 V1 总结", versionId: "v1" }
          ]
        }
      ],
      warningCount: 2
    },
    {
      id: "bitcoin--v1_core_chain",
      title: "从零实现一个渐进式区块链",
      sourcePath: "bitcoin/v1_core_chain",
      status: "not-started",
      currentVersion: "v1",
      legacyAssets: [],
      versions: [],
      warningCount: 1
    }
  ],
  warnings: [
    {
      code: "MISSING_LEGACY_FILE",
      courseId: "languages--japanese--jlpt-n5",
      path: "docs/v2_summary.html",
      message: "missing"
    },
    {
      code: "UNKNOWN_STATUS",
      courseId: "languages--japanese--jlpt-n5",
      path: "languages/japanese/jlpt-n5",
      message: "unknown"
    },
    {
      code: "UNKNOWN_STATUS",
      courseId: "bitcoin--v1_core_chain",
      path: "bitcoin/v1_core_chain",
      message: "version-ready"
    }
  ],
  scannedAt: "2026-09-02T00:00:00.000Z"
};

interface FakeCatalog extends CourseCatalog {
  scanCalls: number;
  getCourseCalls: string[];
  getLegacyAssetCalls: string[];
}

function createFakeCatalog(snapshot: CatalogSnapshot): FakeCatalog {
  return {
    scanCalls: 0,
    getCourseCalls: [],
    getLegacyAssetCalls: [],
    async scan(): Promise<CatalogSnapshot> {
      this.scanCalls += 1;
      return snapshot;
    },
    async getCourse(courseId: string): Promise<CourseSummary | null> {
      this.getCourseCalls.push(courseId);
      return snapshot.courses.find((course) => course.id === courseId) ?? null;
    },
    async getLegacyAsset(courseId: string, assetId: string): Promise<ResolvedLegacyAsset | null> {
      this.getLegacyAssetCalls.push(courseId, assetId);
      return null;
    }
  };
}

describe("catalog routes", () => {
  it("GET /api/courses returns the snapshot courses and scan time", async () => {
    const catalog = createFakeCatalog(SNAPSHOT);
    const app = await buildServer({ catalog });

    const response = await app.inject({ method: "GET", url: "/api/courses" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      courses: SNAPSHOT.courses,
      scannedAt: SNAPSHOT.scannedAt
    });
    expect(catalog.scanCalls).toBe(1);
    await app.close();
  });

  it("caches one snapshot: a second GET does not rescan", async () => {
    const catalog = createFakeCatalog(SNAPSHOT);
    const app = await buildServer({ catalog });

    await app.inject({ method: "GET", url: "/api/courses" });
    await app.inject({ method: "GET", url: "/api/courses" });
    expect(catalog.scanCalls).toBe(1);
    await app.close();
  });

  it("GET /api/courses/:courseId returns the course and only its warnings", async () => {
    const catalog = createFakeCatalog(SNAPSHOT);
    const app = await buildServer({ catalog });

    const response = await app.inject({ method: "GET", url: "/api/courses/languages--japanese--jlpt-n5" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.course).toEqual(SNAPSHOT.courses[0]);
    expect(body.warnings).toHaveLength(2);
    expect(body.warnings.every((warning: { courseId: string }) => warning.courseId === "languages--japanese--jlpt-n5")).toBe(true);
    await app.close();
  });

  it("GET /api/courses/:courseId returns 404 COURSE_NOT_FOUND for unknown ids", async () => {
    const catalog = createFakeCatalog(SNAPSHOT);
    const app = await buildServer({ catalog });

    const response = await app.inject({ method: "GET", url: "/api/courses/no--such--course" });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ code: "COURSE_NOT_FOUND" });
    await app.close();
  });

  it("POST /api/authoring/imports runs a read-only dry-run scan", async () => {
    const catalog = createFakeCatalog(SNAPSHOT);
    const app = await buildServer({ catalog });

    const response = await app.inject({ method: "POST", url: "/api/authoring/imports" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      dryRun: true,
      courses: SNAPSHOT.courses,
      warnings: SNAPSHOT.warnings
    });
    expect(catalog.scanCalls).toBe(1);
    expect(catalog.getCourseCalls).toEqual([]);
    expect(catalog.getLegacyAssetCalls).toEqual([]);
    await app.close();
  });

  it("the catalog contract exposes no write methods", async () => {
    const catalog = createFakeCatalog(SNAPSHOT);
    const methodNames = Object.keys(catalog).filter((key) => typeof catalog[key as keyof FakeCatalog] === "function");
    expect(methodNames.sort()).toEqual(["getCourse", "getLegacyAsset", "scan"]);
  });
});
