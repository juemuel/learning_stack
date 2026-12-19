import type { CatalogSnapshot, CourseCatalog, CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";

/** Minimal in-memory CourseCatalog for authoring tests. */
export function createFakeCatalog(options: {
  courses?: CourseSummary[];
  assets?: Map<string, ResolvedLegacyAsset>;
} = {}): CourseCatalog {
  const courses = options.courses ?? [];
  const assets = options.assets ?? new Map<string, ResolvedLegacyAsset>();
  return {
    async scan(): Promise<CatalogSnapshot> {
      return { courses, warnings: [], scannedAt: "2026-09-02T00:00:00.000Z" };
    },
    async getCourse(courseId: string): Promise<CourseSummary | null> {
      return courses.find((course) => course.id === courseId) ?? null;
    },
    async getLegacyAsset(courseId: string, assetId: string): Promise<ResolvedLegacyAsset | null> {
      return assets.get(`${courseId}/${assetId}`) ?? null;
    }
  };
}
