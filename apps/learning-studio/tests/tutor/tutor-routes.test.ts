import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TutorService } from "../../src/modules/tutor/tutor-service.js";
import { TutorStore } from "../../src/modules/tutor/tutor-store.js";
import { registerTutorRoutes } from "../../src/modules/tutor/tutor-routes.js";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => { for (const action of cleanup.splice(0).reverse()) await action(); });
describe("tutor HTTP boundary", () => {
  it("requires source and key, is read-only on GET, and exposes only safe results", async () => {
    const root = await mkdtemp(join(tmpdir(), "tutor-routes-")); cleanup.push(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
    const sessionId = "sess-1111111111111111", sourceId = "snap-aaaaaaaaaaaaaaaa";
    const complete = vi.fn(async () => JSON.stringify({ answer: "先想想变化的本金。" }));
    const app = Fastify(); cleanup.push(() => app.close());
    await registerTutorRoutes(app, new TutorService({ store: new TutorStore(root), gateway: { complete }, resolver: { resolve: async () => ({ sessionId, activityId: "a1", sourceId,
      courseId: "demo", blueprintId: "v1", activity: { title: "复利", purpose: "理解", contentBlocks: [] }, questions: [] }) } }));
    const path = `/api/learning/sessions/${sessionId}/activities/a1/tutor`;
    expect((await app.inject({ method: "GET", url: path })).statusCode).toBe(400);
    const read = await app.inject({ method: "GET", url: `${path}?sourceId=${sourceId}` });
    expect(read.headers["cache-control"]).toBe("no-store"); expect(read.json().turns).toEqual([]); expect(complete).not.toHaveBeenCalled();
    const payload = { sourceId, kind: "question", question: "为什么？" };
    expect((await app.inject({ method: "POST", url: path, payload })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: path, payload: { ...payload, level: "explain" }, headers: { "idempotency-key": "x" } })).statusCode).toBe(400);
    const sent = await app.inject({ method: "POST", url: path, payload, headers: { "idempotency-key": "x" } });
    expect(sent.statusCode).toBe(200); expect(sent.json().turns[0]).toMatchObject({ level: "hint", status: "succeeded" });
    const repeated = await app.inject({ method: "POST", url: path, payload, headers: { "idempotency-key": "x" } });
    expect(repeated.json()).toEqual(sent.json()); expect(complete).toHaveBeenCalledTimes(1);
    expect((await app.inject({ method: "GET", url: "/api/learning/tutor/status" })).json()).toEqual({ activeRequests: 0 });
  });
});
