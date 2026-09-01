import { describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";

describe("GET /api/health", () => {
  it("reports that the local service is ready", async () => {
    const app = buildServer();
    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    await app.close();
  });
});
