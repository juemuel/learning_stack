/** Isolated, explicit-fake browser acceptance. Never uses real data or provider credentials. */
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildServer } from "../src/server/app.js";
import { FakeContractGenerator } from "../src/modules/syllabus/contract-generator.js";
import { FakeOutlineGenerator } from "../src/modules/syllabus/outline-generator.js";
import { FakeVersionGenerator } from "../src/modules/generation/version-generator.js";

const runtimeRoot = await mkdtemp(join(tmpdir(), "tutor-ui-"));
const fake = new FakeVersionGenerator();
let calls = 0;
const failed = new Set<string>();
const app = await buildServer({ catalog: { scan: async () => ({ courses: [], warnings: [], scannedAt: new Date().toISOString() }), getCourse: async () => null, getLegacyAsset: async () => null },
  runtimeRoot, webRoot: resolve("dist/web"), contractGenerator: new FakeContractGenerator(), outlineGenerator: new FakeOutlineGenerator(),
  versionGenerator: { async generate(context) {
    const payload = await fake.generate(context);
    for (const activity of payload.content.activities) {
      const prose = activity.contentBlocks.find(block => block.type === "prose");
      if (prose?.type === "prose") prose.paragraphs = ["复利把上一期利息加入下一期本金。每一期都要先明确本金、利率与期数，再决定如何计算。"];
    }
    return payload;
  } }, adaptiveGenerator: null, answerJudge: null, promptTrialGateway: null,
  tutorGateway: { async complete(request) {
    calls++;
    const input = JSON.parse(request.user);
    await new Promise(resolve => setTimeout(resolve, 650));
    if (input.question.includes("失败") && !failed.has(input.question)) { failed.add(input.question); throw new Error("explicit offline failure"); }
    const answer = input.kind === "example"
      ? "换一个例子：存入 200 元，年利率 5%。第一年结束后，利息也留在账户里。先想一想：第二年计算利息时，本金应该包含哪两部分？"
      : input.level === "hint" ? "先看第二年开始时，账户里的钱由哪两部分组成。上一年产生的利息是否也留在账户里？先把这一点想清楚，再决定第二年的本金。"
      : input.level === "guide" ? "可以分三步想：\n1. 找出第一年开始时的本金。\n2. 算出第一年利息，把它加入本金。\n3. 用这个新金额计算第二年的利息。\n先试着写出第二步得到的金额表达式。"
      : "我们逐步推导：设初始本金为 P，每期利率为 r。\n第一期结束：本金加利息，得到 P(1+r)。\n第二期以整个 P(1+r) 为本金，得到 P(1+r)^2。\n重复 n 期，可得 $FV=P(1+r)^n$。\n关键在于每期的利息都加入下一期本金，所以利息本身也会产生利息。";
    return JSON.stringify({ answer });
  } }
});
app.get("/api/tutor-acceptance", async () => ({ calls, realProviderCalls: 0 }));
const post = async (url: string, payload: unknown, key: string) => {
  const response = await app.inject({ method: "POST", url, payload, headers: { "Idempotency-Key": key } });
  if (response.statusCode >= 400) throw new Error(`Offline seed HTTP ${response.statusCode}: ${response.body}`);
  return response.json();
};
const seeded = await post("/api/authoring/contract/generate", { seed: "助教隔离验收 · 复利学习（非正式课程）" }, "tutor-seed");
const courseId = seeded.courseId as string;
const approved = await post(`/api/authoring/courses/${courseId}/contract/approve`, { expectedDraftRevision: 0 }, "tutor-approve");
await post(`/api/authoring/courses/${courseId}/syllabus/generate`, { contractRevisionId: approved.contractRevisionId }, "tutor-outline");
await post(`/api/authoring/courses/${courseId}/syllabus/activate`, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "tutor-activate");
const deadline = Date.now() + 10_000;
while (true) {
  const view = (await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` })).json();
  if (view.versions?.[0]?.hasSnapshot) break;
  if (Date.now() > deadline) throw new Error("Offline fixture generation timeout");
  await new Promise(resolve => setTimeout(resolve, 25));
}
const base = await app.listen({ host: "127.0.0.1", port: Number(process.argv[2] ?? 4458) });
console.log(JSON.stringify({ label: "Isolated explicit fake only", base, courseId, url: `${base}/learn/courses/${courseId}/versions/v1` }));
process.on("SIGINT", () => { void app.close().then(() => process.exit(0)); });
process.on("SIGTERM", () => { void app.close().then(() => process.exit(0)); });
