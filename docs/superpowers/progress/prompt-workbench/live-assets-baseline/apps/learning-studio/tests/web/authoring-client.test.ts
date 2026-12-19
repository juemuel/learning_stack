import { describe, expect, it, vi } from "vitest";
import { createAuthoringClient, ApiError } from "../../src/web/api/authoring-client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("authoring client", () => {
  it("posts create with an Idempotency-Key header and returns the draft", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: "my-course", draftRevision: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createAuthoringClient();
    const body = { id: "my-course", title: "T", description: "", language: "zh-CN", layoutPreset: "workbook-two-column" as const, modules: [] };
    const draft = await client.createCourse(body, "key-1");
    expect(draft.id).toBe("my-course");
    expect(fetchMock).toHaveBeenCalledWith("/api/authoring/courses", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "Idempotency-Key": "key-1" }) }));
    vi.unstubAllGlobals();
  });

  it("maps a 409 COURSE_ID_TAKEN into an ApiError carrying code and status", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ code: "COURSE_ID_TAKEN" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    const client = createAuthoringClient();
    await expect(client.createCourse({ id: "taken", title: "T", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [] }, "k2")).rejects.toMatchObject({ status: 409, code: "COURSE_ID_TAKEN" });
    vi.unstubAllGlobals();
  });
});
