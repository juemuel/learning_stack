import { afterEach, expect, it, vi } from "vitest";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { HttpAIGateway, type AIGatewayRequest } from "../../src/modules/ai/ai-gateway.js";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";

const resources: Array<{ app: FastifyInstance; root: string }> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const { app, root } of resources.splice(0)) {
    await app.close();
    const target = resolve(root);
    if (dirname(target) !== resolve(tmpdir()) || !basename(target).startsWith("prompt-workbench-acceptance-")) throw new Error("Unexpected cleanup target");
    await rm(target, { recursive: true, force: true, maxRetries: 5 });
  }
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-acceptance-"));
  const requests: AIGatewayRequest[] = [];
  const raw = JSON.stringify({ verdict: "correct", feedback: "隔离节点测试的示例反馈" });
  const gateway = { complete: async (request: AIGatewayRequest) => { requests.push(structuredClone(request)); return raw; } };
  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot: root,
    outlineGenerator: null, contractGenerator: null, versionGenerator: null, adaptiveGenerator: null, answerJudge: null,
    ...{ promptTrialGateway: gateway, promptTrialModel: "injected-acceptance-provider" } });
  resources.push({ app, root });
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const guard = join(root, "learning", "progress", "unchanged-course.json");
  await mkdir(dirname(guard), { recursive: true });
  await writeFile(guard, '{"courseId":"guard-course","completed":false}\n');
  async function http(path = "", method = "GET", body?: unknown) {
    const response = await fetch(base + "/api/prompt-workbench" + path, { method,
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  }
  return { root, app, base, requests, raw, guard, http };
}

async function courseHashes(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  async function walk(path: string, relative = "") {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (!relative && ["prompt-config", "prompt-workbench"].includes(entry.name)) continue;
      const next = relative ? relative + "/" + entry.name : entry.name;
      const target = join(path, entry.name);
      if (entry.isDirectory()) await walk(target, next);
      else result[next] = createHash("sha256").update(await readFile(target)).digest("hex");
    }
  }
  await walk(root);
  return result;
}

it("real HTTP exposes all nine actual nodes and previews without AI or course changes", async () => {
  const h = await fixture();
  const before = await courseHashes(h.root);
  const initial = await h.http();
  expect(initial.status).toBe(200);
  const workspace = initial.body;
  expect(workspace.active.bundle.baseProfile).toBe("accepted");
  expect(workspace.draft).toBeNull();
  expect(workspace.nodes.map((node: any) => node.id).sort()).toEqual([
    "course-contract", "learning-design", "course-outline", "version-content", "activity-plan",
    "activity-draft", "activity-editor", "activity-assessment", "answer-judge"].sort());
  for (const node of workspace.nodes) {
    const preview = await h.http("/preview", "POST", { nodeId: node.id, bundle: workspace.active.bundle });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ nodeId: node.id, contextSource: "example", bundleHash: workspace.active.bundleHash });
    expect(preview.body.request.system.length).toBeGreaterThan(0);
    expect(preview.body.request.user.length).toBeGreaterThan(0);
  }
  expect(h.requests).toEqual([]);
  expect(await courseHashes(h.root)).toEqual(before);
});

it("real HTTP persists draft separately, detects concurrent saves and activates only the saved revision", async () => {
  const h = await fixture();
  const before = await courseHashes(h.root);
  const initial = await h.http();
  expect(initial.status).toBe(200);
  const workspace = initial.body;
  const part = workspace.parts.find((value: any) => value.editable && value.nodeIds.includes("answer-judge"));
  expect(part).toBeDefined();
  const bundle = structuredClone(workspace.active.bundle);
  bundle.texts[part.key] += "\n配置编辑验收标记";
  const saves = await Promise.all([h.http("/draft", "PUT", { expectedDraftRevisionId: null, bundle }),
    h.http("/draft", "PUT", { expectedDraftRevisionId: null, bundle })]);
  expect(saves.map(value => value.status).sort()).toEqual([200, 409]);
  const saved = saves.find(value => value.status === 200)!.body;
  expect(saved.active.revisionId).toBe(workspace.active.revisionId);
  expect(saved.draft.bundle).toEqual(bundle);
  const conflict = await h.http("/activate", "POST", { expectedDraftRevisionId: workspace.active.revisionId, expectedActiveRevisionId: workspace.active.revisionId });
  expect(conflict.status).toBe(409);
  const enabled = await h.http("/activate", "POST", { expectedDraftRevisionId: saved.draft.revisionId, expectedActiveRevisionId: workspace.active.revisionId });
  expect(enabled.status).toBe(200);
  expect(enabled.body.active.bundle).toEqual(bundle);
  const restored = await h.http("/restore", "POST", { expectedDraftRevisionId: enabled.body.draft?.revisionId ?? null, revisionId: "builtin-default" });
  expect(restored.status).toBe(200);
  expect(restored.body.active.bundle).toEqual(bundle);
  expect(restored.body.draft.bundle).toEqual(workspace.defaults.bundle);
  expect(h.requests).toEqual([]);
  expect(await courseHashes(h.root)).toEqual(before);
});

it("explicit isolated trial sends the previewed request exactly once and preserves actual response bytes", async () => {
  const h = await fixture();
  const before = await courseHashes(h.root);
  const initial = await h.http();
  expect(initial.status).toBe(200);
  const workspace = initial.body;
  const part = workspace.parts.find((value: any) => value.editable && value.nodeIds.includes("answer-judge"));
  const bundle = structuredClone(workspace.active.bundle);
  bundle.texts[part.key] += "\n只用于独立试跑的标记";
  const preview = await h.http("/preview", "POST", { nodeId: "answer-judge", bundle });
  expect(preview.status).toBe(200);
  expect(JSON.stringify(preview.body.request)).toContain("只用于独立试跑的标记");
  const payload = { clientRequestId: randomUUID(), nodeId: "answer-judge", bundle };
  const first = await h.http("/trials", "POST", payload);
  expect(first.status).toBe(202);
  const trialId = first.body.trialId;
  const repeated = await h.http("/trials", "POST", payload);
  expect(repeated.status).toBe(202);
  expect(repeated.body.trialId).toBe(trialId);
  const conflict = await h.http("/trials", "POST", { ...payload, nodeId: "course-contract" });
  expect(conflict.status).toBe(409);
  let trial = (await h.http("/trials/" + encodeURIComponent(trialId))).body;
  const deadline = Date.now() + 5000;
  while (["queued", "running"].includes(trial.status) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 10));
    trial = (await h.http("/trials/" + encodeURIComponent(trialId))).body;
  }
  expect(trial.status).toBe("succeeded");
  expect(trial.rawResponse).toBe(h.raw);
  expect(trial.responseHash).toBe(createHash("sha256").update(h.raw).digest("hex"));
  expect(trial.parsedOutput).toEqual(JSON.parse(h.raw));
  expect(trial.validation.status).toBe("shape-passed");
  expect(trial.bundleHash).toBe(preview.body.bundleHash);
  expect(h.requests).toEqual([preview.body.request]);
  expect((await h.http()).body.active.bundle).toEqual(workspace.active.bundle);
  expect((await h.http("/trials/" + encodeURIComponent(trialId))).body.rawResponse).toBe(h.raw);
  expect(await courseHashes(h.root)).toEqual(before);
});


it("real HTTP retains the active configuration across a server restart without regenerating anything", async () => {
  const h = await fixture();
  const before = await courseHashes(h.root);
  const initial = await h.http();
  expect(initial.status).toBe(200);
  const workspace = initial.body;
  const part = workspace.parts.find((value: any) => value.editable && value.nodeIds.includes("answer-judge"));
  const bundle = structuredClone(workspace.active.bundle);
  bundle.texts[part.key] += "\n服务重启持久化验收标记";
  const saved = await h.http("/draft", "PUT", { expectedDraftRevisionId: null, bundle });
  expect(saved.status).toBe(200);
  const enabled = await h.http("/activate", "POST", {
    expectedDraftRevisionId: saved.body.draft.revisionId,
    expectedActiveRevisionId: workspace.active.revisionId
  });
  expect(enabled.status).toBe(200);
  await h.app.close();
  const reopened = await buildServer({ catalog: createFakeCatalog(), runtimeRoot: h.root,
    outlineGenerator: null, contractGenerator: null, versionGenerator: null, adaptiveGenerator: null, answerJudge: null,
    ...{ promptTrialGateway: null } });
  resources.find(resource => resource.root === h.root)!.app = reopened;
  const base = await reopened.listen({ host: "127.0.0.1", port: 0 });
  const response = await fetch(base + "/api/prompt-workbench");
  expect(response.status).toBe(200);
  const reloaded = await response.json() as any;
  expect(reloaded.active).toEqual(enabled.body.active);
  expect(reloaded.active.bundle.texts[part.key]).toContain("服务重启持久化验收标记");
  expect(h.requests).toEqual([]);
  expect(await courseHashes(h.root)).toEqual(before);
});


it("real production HTTP freezes configuration through contract self-correction and hot-loads it for the next operation", async () => {
  vi.stubEnv("LEARNING_STUDIO_AI_BASE_URL", "https://provider.invalid");
  vi.stubEnv("LEARNING_STUDIO_AI_MODEL", "intercepted-production-acceptance");
  for (const key of ["LEARNING_STUDIO_CONTRACT_GENERATOR", "LEARNING_STUDIO_OUTLINE_GENERATOR", "LEARNING_STUDIO_VERSION_GENERATOR", "LEARNING_STUDIO_ADAPTIVE_GENERATOR"]) vi.stubEnv(key, "");
  const root = await mkdtemp(join(tmpdir(), "prompt-workbench-acceptance-"));
  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot: root, promptTrialGateway: null });
  resources.push({ app, root });
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  const response = await fetch(base + "/api/prompt-workbench");
  expect(response.status).toBe(200);
  const workspace = await response.json() as any;
  expect(workspace.active.bundle.baseProfile).toBe("accepted");
  const part = workspace.parts.find((item: any) => item.editable && item.key.startsWith("course-contract.system"));
  expect(part).toBeDefined();
  const marker = "HTTP生产热加载验收标记";
  const bundle = structuredClone(workspace.active.bundle);
  bundle.texts[part.key] += "\n" + marker;
  const requests: AIGatewayRequest[] = [];
  vi.spyOn(HttpAIGateway.prototype, "complete").mockImplementation(async request => {
    requests.push(structuredClone(request));
    if (requests.length === 1) {
      const draftResponse = await fetch(base + "/api/prompt-workbench/draft", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedDraftRevisionId: null, bundle }) });
      expect(draftResponse.status).toBe(200);
      const saved = await draftResponse.json() as any;
      const activation = await fetch(base + "/api/prompt-workbench/activate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedDraftRevisionId: saved.draft.revisionId, expectedActiveRevisionId: workspace.active.revisionId }) });
      expect(activation.status).toBe(200);
    }
    // Deliberately invalid shape exercises the existing one-time outer self-correction.
    // This is an intercepted transport assertion, never a real AI quality sample.
    return "{}";
  });
  async function generate() {
    return fetch(base + "/api/authoring/contract/generate", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": randomUUID() }, body: JSON.stringify({ seed: "原创复利入门课程，仅用于隔离生产接线测试" }) });
  }
  expect((await generate()).status).toBe(503);
  expect(requests).toHaveLength(2);
  expect(requests.every(request => !request.system.includes(marker))).toBe(true);
  expect((await generate()).status).toBe(503);
  expect(requests).toHaveLength(4);
  expect(requests.slice(2).every(request => request.system.includes(marker))).toBe(true);
});
