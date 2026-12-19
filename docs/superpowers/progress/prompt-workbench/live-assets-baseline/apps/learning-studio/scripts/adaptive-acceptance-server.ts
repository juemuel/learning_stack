/** Explicit offline acceptance server: real buildServer + web build, disposable runtime. */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildServer } from "../src/server/app.js";
import { FakeContractGenerator } from "../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../src/modules/syllabus/outline-generator.js";
import { ProtocolProvider } from "../tests/acceptance/adaptive-protocol-provider.js";

const runtimeRoot = await mkdtemp(join(tmpdir(), "adaptive-ui-acceptance-"));
const provider = new ProtocolProvider();
const contractGenerator = new FakeContractGenerator();
const generateContract = contractGenerator.generate.bind(contractGenerator);
contractGenerator.generate = async input => {
  const draft = await generateContract(input);
  draft.contract.assessment.relationshipPattern = "anchored-and-activity-end";
  return draft;
};
const app = await buildServer({
  catalog: {
    scan: async () => ({ courses: [], warnings: [], scannedAt: new Date().toISOString() }),
    getCourse: async () => null,
    getLegacyAsset: async () => null
  },
  runtimeRoot,
  webRoot: resolve("dist/web"),
  contractGenerator,
  outlineGenerator: new FakeOutlineGenerator(),
  adaptiveGenerator: provider,
  versionGenerator: null,
  answerJudge: null
});
const post = async (url: string, payload: unknown, key: string) => {
  const response = await app.inject({ method: "POST", url, payload, headers: { "Idempotency-Key": key } });
  if (response.statusCode >= 400) throw new Error(`Acceptance seed HTTP ${response.statusCode}`);
  return response.json();
};
const seed = await post("/api/authoring/contract/generate", { seed: "Explicit fake protocol fixture — compound interest" }, "acceptance-seed");
const courseId = seed.courseId as string;
const approved = await post(`/api/authoring/courses/${courseId}/contract/approve`, { expectedDraftRevision: 0 }, "acceptance-approve");
await post(`/api/authoring/courses/${courseId}/syllabus/generate`, { contractRevisionId: approved.contractRevisionId }, "acceptance-outline");
const base = await app.listen({ host: "127.0.0.1", port: Number(process.argv[2] ?? 4415) });
console.log(JSON.stringify({ label: "Explicit fake protocol fixture; real AI calls: 0", base, courseId,
  modeSelectionUrl: `${base}/author/syllabus/${courseId}`, runtimeRoot }, null, 2));
const shutdown = async () => { await app.close(); process.exit(0); };
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
