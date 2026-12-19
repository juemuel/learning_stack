import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** 文档契约（Task 0）：设计 spec 必须固化激活即冻结与预生成时序的裁定。 */
const SPEC_PATH = join(process.cwd(), "..", "..", "docs/superpowers/specs/2026-09-24-eager-version-generation-design.md");

describe("eager version generation 设计文档契约", () => {
  const spec = (() => {
    try {
      return readFileSync(SPEC_PATH, "utf8");
    } catch {
      return null;
    }
  })();

  it("激活大纲 = 最终确认；三入口统一冻结", () => {
    expect(spec).not.toBeNull();
    expect(spec!).toContain("激活大纲 = 最终确认");
    expect(spec!).toContain("SYLLABUS_LOCKED");
  });

  it("激活后预生成第一个 Version，完成后预生成相邻下一个", () => {
    expect(spec!).toContain("激活后预生成第一个 Version");
    expect(spec!).toContain("完成后预生成相邻下一个 Version");
  });

  it("学习页不触发 Generation Job、不轮询", () => {
    expect(spec!).toContain("学习页不触发 Generation Job");
    expect(spec!).toContain("不轮询");
  });

  it("必答两项：supersede S-A fork 条款 + 新建课程出路", () => {
    expect(spec!).toContain("supersede");
    expect(spec!).toContain("无快照阶段 fork");
    expect(spec!).toContain("新建课程");
  });

  it("双路径纪律与存量补偿", () => {
    expect(spec!).toContain("persist-then-fail");
    expect(spec!).toContain("补偿");
    expect(spec!).toContain("not-started");
  });
});
