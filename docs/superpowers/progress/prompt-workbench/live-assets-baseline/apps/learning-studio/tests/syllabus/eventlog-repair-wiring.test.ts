import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

describe("EventLog 截断尾行的真实重启接线（v2 复审收口）", () => {
  it("events.jsonl 末行半写 → buildServer 冷启动不崩、sidecar 保留证据、主文件清洁、后续操作正常", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "sa-elrepair-"));
    tempRoots.push(runtimeRoot);
    const eventsFile = join(runtimeRoot, "authoring", "events.jsonl");

    // 一条合法的 authoring started + 一条被截断的半行（模拟 append 中途进程被杀）
    await mkdir(dirname(eventsFile), { recursive: true });
    await writeFile(
      eventsFile,
      JSON.stringify({ id: "evt-ok-1", ts: "2026-09-04T00:00:00.000Z", key: "k-ok", courseId: "c1", action: "create", requestHash: "h".repeat(64), phase: "started" }) + "\n",
      "utf8"
    );
    await appendFile(eventsFile, '{"id":"evt-half","ts":"2026-09-04T00:00:01.000Z","key":"k-half","course', "utf8");

    // 冷启动（authoring recovery 先跑（容忍末行），syllabus recovery 触发 repairTruncatedTail）
    const app = await buildServer({
      catalog: createFakeCatalog(),
      runtimeRoot,
      outlineGenerator: new FakeOutlineGenerator()
    });

    // sidecar 保留证据；主文件不再含残行
    const sidecar = await readFile(`${eventsFile}.corrupt`, "utf8");
    expect(sidecar).toContain("# quarantined");
    expect(sidecar).toContain('"id":"evt-half"');
    const main = await readFile(eventsFile, "utf8");
    expect(main).not.toContain("evt-half");
    expect(main).toContain("evt-ok-1"); // 完整事件保留

    // 重启后服务照常工作（真实 HTTP 链路）
    const gen = await app.inject({
      method: "POST",
      url: "/api/authoring/syllabus/generate",
      headers: { "idempotency-key": "elr-g1" },
      payload: { userBrief: "我想学日语五十音" }
    });
    expect(gen.statusCode).toBe(201);
    const after = await readFile(eventsFile, "utf8");
    expect(after).toContain("evt-ok-1"); // 历史仍在
    expect(after.endsWith("\n")).toBe(true); // 新 append 落在清洁的行边界上
    await app.close();
  });
});
