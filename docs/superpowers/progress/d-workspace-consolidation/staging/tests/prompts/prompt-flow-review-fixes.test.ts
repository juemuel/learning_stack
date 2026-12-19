import { it, expect } from "vitest";
import Fastify from "fastify";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PromptFlowService } from "../../src/modules/prompts/prompt-flow-service.js";
import { registerPromptFlowRoutes } from "../../src/modules/prompts/prompt-flow-routes.js";
import { FLOW_ALLOWED_STARTS } from "../../src/modules/prompts/prompt-flow-registry.js";
import { AiLearningDesignGenerator } from "../../src/modules/syllabus/ai-learning-design-generator.js";
import { ACCEPTED_PROMPTS, DEVELOPMENT_PROMPTS, createPromptSnapshot } from "../../src/modules/prompts/prompt-bundle.js";
import { flowExample } from "../../src/modules/prompts/prompt-flow-input.js";
import type { AIGatewayRequest } from "../../src/modules/ai/ai-gateway.js";
import type { FlowKind, FlowPreview, FlowPreviewInput } from "../../src/shared/prompt-flow-contracts.js";
import { fixtureDesign, flowInput, recordingFlowGateway, waitForFlow } from "./fixtures/prompt-flow-fixtures.js";

it.each(["provenance", "provider"])("production design freezes references before awaiting %s", async phase => {
  let release!: () => void;
  let signal!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  const reached = new Promise<void>(resolve => { signal = resolve; });
  const requests: AIGatewayRequest[] = [];
  const snapshot = createPromptSnapshot(DEVELOPMENT_PROMPTS);
  const generator = new AiLearningDesignGenerator({
    complete: async request => {
      requests.push(structuredClone(request));
      if (phase === "provider") { signal(); await barrier; }
      return JSON.stringify(fixtureDesign);
    }
  }, {
    capture: () => snapshot,
    recordUse: async () => {
      if (phase === "provenance") { signal(); await barrier; }
    }
  });
  const input = { userBrief: "original brief", references: [{ label: "ORIGINAL_REFERENCE", content: "original source" }], current: null };
  const pending = generator.generate(input);
  await reached;
  input.references[0].label = "MUTATED_AFTER_CALL";
  input.references[0].content = "changed source";
  input.userBrief = "changed brief";
  release();
  const result = await pending;
  expect(requests).toHaveLength(1);
  expect(requests[0].user).toContain("ORIGINAL_REFERENCE");
  expect(requests[0].user).not.toContain("MUTATED_AFTER_CALL");
  expect(result.grounding.userSources).toEqual(["ORIGINAL_REFERENCE"]);
});

const starts = (Object.entries(FLOW_ALLOWED_STARTS) as Array<[FlowKind, typeof FLOW_ALLOWED_STARTS[FlowKind]]>)
  .flatMap(([flowKind, nodes]) => nodes.flatMap(startNodeId => ["accepted", "development"].map(profile => ({ flowKind, startNodeId, profile }))));
it.each(starts)("$profile $flowKind/$startNodeId example copies to custom through HTTP without AI", async ({ flowKind, startNodeId, profile }) => {
  const root = await mkdtemp(join(tmpdir(), "flow-roundtrip-"));
  const recorded = recordingFlowGateway();
  const service = await PromptFlowService.open({ root, gateway: recorded.gateway, model: "recorded" });
  const app = Fastify();
  await registerPromptFlowRoutes(app, service);
  try {
    const { clientRequestId, ...input } = flowInput({ flowKind, startNodeId, promptBundle: profile === "accepted" ? ACCEPTED_PROMPTS : DEVELOPMENT_PROMPTS });
    const response = await app.inject({ method: "POST", url: "/api/prompt-workbench/flow-preview", payload: input });
    expect(response.statusCode).toBe(200);
    const example = response.json() as FlowPreview;
    expect(example).toHaveProperty("startContext");
    const customResponse = await app.inject({
      method: "POST", url: "/api/prompt-workbench/flow-preview",
      payload: { ...input, contextSource: "custom", startContext: example.startContext }
    });
    expect(customResponse.statusCode).toBe(200);
    const custom = customResponse.json() as FlowPreview;
    expect(custom.startContext).toEqual(example.startContext);
    expect(custom.processedSeed).toEqual(example.processedSeed);
    expect(custom.maxAICalls).toBe(example.maxAICalls);
    expect(custom.minAICalls).toBe(example.minAICalls);
    expect(custom.promptHash).toBe(example.promptHash);
    expect(custom.transferHash).toBe(example.transferHash);
    if (startNodeId === "activity-editor" || startNodeId === "activity-assessment") {
      expect(example.startContext).toHaveProperty("originalRequest");
      expect(example.startContext).toHaveProperty(startNodeId === "activity-editor" ? "draft" : "edited");
    }
    expect(recorded.nodes).toEqual([]);
    expect(await readdir(root)).toEqual([]);
  } finally { await app.close(); }
});

it("identity-free compat conflict rejects preview and POST with a path before reservation", async () => {
  const root = await mkdtemp(join(tmpdir(), "flow-compat-conflict-"));
  const recorded = recordingFlowGateway();
  const service = await PromptFlowService.open({ root, gateway: recorded.gateway, model: "recorded" });
  const app = Fastify();
  await registerPromptFlowRoutes(app, service);
  const context = flowExample("version-content", createPromptSnapshot(DEVELOPMENT_PROMPTS));
  delete context.identity;
  context.learningDesign = { ...context.learningDesign, competencyGoal: "能解释不同的目标" };
  const input = flowInput({ flowKind: "compat-version", startNodeId: "version-content", contextSource: "custom", startContext: context });
  const { clientRequestId, ...preview } = input;
  try {
    for (const [url, payload] of [["/flow-preview", preview], ["/flows", input]] as const) {
      const response = await app.inject({ method: "POST", url: "/api/prompt-workbench" + url, payload });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: "INVALID_FLOW_CONTEXT", message: expect.stringContaining("startContext.learningDesign") });
    }
    expect(recorded.nodes).toEqual([]);
    expect(await readdir(root)).toEqual([]);
  } finally { await app.close(); }
});

it("matching identity-free compat context succeeds with one real recorded call", async () => {
  const root = await mkdtemp(join(tmpdir(), "flow-compat-match-"));
  const recorded = recordingFlowGateway();
  const service = await PromptFlowService.open({ root, gateway: recorded.gateway, model: "recorded" });
  const context = flowExample("version-content", createPromptSnapshot(DEVELOPMENT_PROMPTS));
  delete context.identity;
  const input = flowInput({ flowKind: "compat-version", startNodeId: "version-content", contextSource: "custom", startContext: context });
  const { clientRequestId, ...preview } = input;
  expect((await service.preview(preview as FlowPreviewInput)).maxAICalls).toBe(1);
  const initial = await service.start(input);
  expect((await waitForFlow(service, initial.flowId)).status).toBe("succeeded");
  expect(recorded.nodes).toEqual(["version-content"]);
});

it("skipped assessment details report no output with their actual skip reason", async () => {
  const root = await mkdtemp(join(tmpdir(), "flow-skipped-detail-"));
  const recorded = recordingFlowGateway();
  const service = await PromptFlowService.open({ root, gateway: recorded.gateway, model: "recorded" });
  const initial = await service.start(flowInput({ startNodeId: "activity-editor" }));
  const run = await waitForFlow(service, initial.flowId);
  const skipped = run.steps.filter(step => step.status === "skipped");
  expect(skipped).toHaveLength(3);
  for (const step of skipped) {
    await expect(service.step(run.flowId, step.stepId)).rejects.toMatchObject({ status: 404, code: "FLOW_STEP_NOT_READY", message: step.reason });
  }
});
