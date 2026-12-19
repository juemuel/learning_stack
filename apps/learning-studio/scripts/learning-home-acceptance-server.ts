/** Offline UI acceptance fixture: isolated runtime, explicit fakes, zero provider calls. */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildServer } from "../src/server/app.js";
import { FakeContractGenerator } from "../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../src/modules/syllabus/outline-generator.js";
import { FakeVersionGenerator } from "../src/modules/generation/version-generator.js";

const runtimeRoot = await mkdtemp(join(tmpdir(), "learning-home-ui-"));
const app = await buildServer({
  catalog: { scan: async () => ({ courses: [], warnings: [], scannedAt: new Date().toISOString() }), getCourse: async () => null, getLegacyAsset: async () => null },
  runtimeRoot, webRoot: resolve("dist/web"), contractGenerator: new FakeContractGenerator(),
  outlineGenerator: new FakeOutlineGenerator(), versionGenerator: new FakeVersionGenerator(), adaptiveGenerator: null,
  answerJudge: null, promptTrialGateway: null
});
const post = async (url: string, payload: unknown, key: string) => {
  const response = await app.inject({ method: "POST", url, payload, headers: { "Idempotency-Key": key } });
  if (response.statusCode >= 400) throw new Error(`Acceptance seed HTTP ${response.statusCode}: ${response.body}`);
  return response.json();
};
const seed = await post("/api/authoring/contract/generate", { seed: "现金流与时间价值（离线验收课程）" }, "home-seed");
const courseId = seed.courseId as string;
const approved = await post(`/api/authoring/courses/${courseId}/contract/approve`, { expectedDraftRevision: 0 }, "home-approve");
await post(`/api/authoring/courses/${courseId}/syllabus/generate`, { contractRevisionId: approved.contractRevisionId }, "home-outline");
await post(`/api/authoring/courses/${courseId}/syllabus/activate`, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "home-activate");
const deadline = Date.now() + 10_000;
while (true) {
  const response = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
  if (response.json().versions?.[0]?.hasSnapshot) break;
  if (Date.now() > deadline) throw new Error("Offline fixture generation did not complete");
  await new Promise(resolve => setTimeout(resolve, 25));
}
const created = await post("/api/learning/sessions", { courseId, blueprintId: "v1" }, "home-session");
const sessionId = created.session.sessionId as string;
const view = (await app.inject({ method: "GET", url: `/api/learning/sessions/${sessionId}` })).json();
for (const activity of view.activities) {
  for (const binding of activity.questionBindings.filter((binding: { required: boolean }) => binding.required)) {
    await post(`/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`, { answer: "c-b" }, "home-wrong");
    await post(`/api/learning/sessions/${sessionId}/question-bindings/${binding.bindingId}/attempts`, { answer: "c-a" }, "home-correct");
  }
  await post(`/api/learning/sessions/${sessionId}/activities/${activity.id}/complete`, {}, `home-complete-${activity.id}`);
}
await post(`/api/learning/sessions/${sessionId}/complete-version`, {}, "home-complete-version");
const review = await post("/api/review/sessions", { courseId, mode: "wrong-answer" }, "home-review");
await post(`/api/review/sessions/${review.session.reviewSessionId}/items/${review.session.items[0].itemId}/attempts`, { answer: "c-b" }, "home-review-gap");
const base = await app.listen({ host: "127.0.0.1", port: Number(process.argv[2] ?? 4457) });
console.log(JSON.stringify({ label: "Offline acceptance fixture; real AI calls: 0", base, runtimeRoot, courseId }));
const shutdown = async () => { await app.close(); process.exit(0); };
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
