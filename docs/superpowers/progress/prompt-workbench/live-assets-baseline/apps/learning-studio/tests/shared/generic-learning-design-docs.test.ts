import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Task 7 文档断言（只读）：B-1 交叉引用与路线撤销、README 两阶段计量说明、
 * 设计规范的审批记录必须真实落盘——文档与实现的一致性由 CI 锁定。
 */
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

const read = async (...segments: string[]): Promise<string> => readFile(join(repoRoot, ...segments), "utf8");

describe("generic learning design docs（Task 7：文档一致性）", () => {
  it("backlog B-1 引用 Contract 规范并声明模板路线撤销", async () => {
    const backlog = await read("docs", "superpowers", "backlog.md");
    expect(backlog).toContain("2026-09-14-generic-learning-design-contract-design.md");
    expect(backlog).toContain("课程画像级 teachingNorms 默认模板");
    expect(backlog).toContain("撤销");
    expect(backlog).toContain("联网检索"); // 第三层保持驳回
  });

  it("README 记录两阶段请求计量与参考资料限制", async () => {
    const readme = await read("apps", "learning-studio", "README.md");
    expect(readme).toContain("两次 AI provider 请求");
    expect(readme).toContain("Contract 阶段失败时不调用大纲阶段");
    expect(readme).toContain("12,000 字符");
    expect(readme).toContain("deterministic-only");
  });

  it("设计规范含审批记录（2026-09-14）", async () => {
    const spec = await read("docs", "superpowers", "specs", "2026-09-14-generic-learning-design-contract-design.md");
    expect(spec).toContain("设计审批通过（2026-09-14）");
    expect(spec).toContain("reviewMode");
  });
});
