import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { loadDotEnvFile } from "../../src/server/config.js";

const TEST_KEY = "LEARNING_STUDIO_TEST_DOTENV_VALUE";

afterEach(() => {
  delete process.env[TEST_KEY];
});

describe("loadDotEnvFile", () => {
  it("加载应用 .env 文件中的服务端变量", async () => {
    const dir = await mkdtemp(join(tmpdir(), "learning-studio-env-"));
    const path = join(dir, ".env");
    await writeFile(path, `${TEST_KEY}=loaded-value\n`, "utf8");

    try {
      loadDotEnvFile(path);
      expect(process.env[TEST_KEY]).toBe("loaded-value");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("环境变量已由启动器提供时不覆盖现有值", async () => {
    process.env[TEST_KEY] = "process-value";
    const dir = await mkdtemp(join(tmpdir(), "learning-studio-env-"));
    const path = join(dir, ".env");
    await writeFile(path, `${TEST_KEY}=file-value\n`, "utf8");

    try {
      loadDotEnvFile(path);
      expect(process.env[TEST_KEY]).toBe("process-value");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
