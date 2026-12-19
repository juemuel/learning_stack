import { describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import type { CatalogSnapshot, CourseCatalog } from "../../src/shared/api-contracts.js";

function createFakeCatalog(): CourseCatalog {
  const emptySnapshot: CatalogSnapshot = { courses: [], warnings: [], scannedAt: "" };
  return {
    scan: async () => emptySnapshot,
    getCourse: async () => null,
    getLegacyAsset: async () => null
  };
}

describe("GET /api/health", () => {
  it("reports that the local service is ready", async () => {
    const app = await buildServer({ catalog: createFakeCatalog() });
    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    await app.close();
  });
});
