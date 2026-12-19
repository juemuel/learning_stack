import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import { loadConfig, ConfigError } from "../../src/server/config.js";

const repositoryRoot = resolve(fileURLToPath(new URL("../../../../", import.meta.url)));

const tempRoots: string[] = [];

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeTempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

describe("loadConfig", () => {
  it("resolves the documented defaults from the repository root", () => {
    const config = loadConfig({}, repositoryRoot);

    expect(config).toEqual({
      host: "127.0.0.1",
      port: 4310,
      repositoryRoot,
      dataRoot: join(repositoryRoot, "data"),
      runtimeRoot: join(repositoryRoot, ".learning-studio"),
      webRoot: join(repositoryRoot, "apps", "learning-studio", "dist", "web")
    });
  });

  it("reads the supported environment variables", () => {
    const config = loadConfig(
      { LEARNING_STUDIO_HOST: "localhost", LEARNING_STUDIO_PORT: "9999" },
      repositoryRoot
    );
    expect(config.host).toBe("localhost");
    expect(config.port).toBe(9999);
  });

  it("throws ConfigError for an invalid port", () => {
    for (const invalid of ["not-a-port", "0", "-1", "65536", "1.5"]) {
      expect(() => loadConfig({ LEARNING_STUDIO_PORT: invalid }, repositoryRoot)).toThrow(
        ConfigError
      );
    }
  });

  it("throws ConfigError when the data directory is missing", async () => {
    const emptyRoot = await makeTempDir("learning-studio-config-empty-");
    expect(() => loadConfig({}, emptyRoot)).toThrow(ConfigError);
  });

  it("throws ConfigError when the data directory is outside the repository root", async () => {
    const outsideData = await makeTempDir("learning-studio-config-outside-");
    expect(() =>
      loadConfig({ LEARNING_STUDIO_DATA_DIR: outsideData }, repositoryRoot)
    ).toThrow(ConfigError);
  });
});

describe("Slice 1 end-to-end acceptance", () => {
  const COURSE_ID = "languages--japanese--jlpt-n5";
  const LEARN_HTML = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>V1 学习记录 · JLPT N5</title></head>
<body>
  <h1>V1 课程导学与学习方法</h1>
  <script>alert("legacy interactive script")</script>
</body>
</html>`;

  const STATE = {
    course: "JLPT N5 日语渐进式学习课程",
    state: "current",
    currentVersion: "v1",
    versions: [
      {
        id: "v1",
        title: "课程导学与学习方法",
        status: "reviewing",
        learnHtml: "docs/v1_learn.html",
        summaryHtml: "docs/v1_summary.html"
      }
    ]
  };

  async function createDataFixture(): Promise<string> {
    const root = await makeTempDir("learning-studio-acceptance-");
    const docs = join(root, "languages", "japanese", "jlpt-n5", "docs");
    await mkdir(docs, { recursive: true });
    await writeFile(join(docs, "course-state.json"), JSON.stringify(STATE, null, 2), "utf8");
    await writeFile(join(docs, "progress.html"), "<!doctype html><title>进度</title>", "utf8");
    await writeFile(join(docs, "v1_learn.html"), LEARN_HTML, "utf8");
    await writeFile(join(docs, "v1_summary.html"), "<!doctype html><title>V1 总结</title>", "utf8");
    return root;
  }

  async function snapshotFiles(root: string): Promise<Map<string, Buffer>> {
    const docs = join(root, "languages", "japanese", "jlpt-n5", "docs");
    const names = ["course-state.json", "progress.html", "v1_learn.html", "v1_summary.html"];
    const files = new Map<string, Buffer>();
    for (const name of names) {
      files.set(name, await readFile(join(docs, name)));
    }
    return files;
  }

  it("serves health, catalog, dry-run import, and sandboxed legacy HTML without touching sources", async () => {
    const dataRoot = await createDataFixture();
    const before = await snapshotFiles(dataRoot);

    const catalog = new FileCourseCatalog(dataRoot);
    const app = await buildServer({ catalog });

    // 1. Health
    const health = await app.inject({ method: "GET", url: "/api/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: "ok" });

    // 2. One normalized course
    const courses = await app.inject({ method: "GET", url: "/api/courses" });
    expect(courses.statusCode).toBe(200);
    const coursesBody = courses.json();
    expect(coursesBody.courses).toHaveLength(1);
    expect(coursesBody.courses[0]).toMatchObject({
      id: COURSE_ID,
      status: "in-progress",
      currentVersion: "v1"
    });

    // 3. Dry-run import
    const imports = await app.inject({ method: "POST", url: "/api/authoring/imports" });
    expect(imports.statusCode).toBe(200);
    expect(imports.json().dryRun).toBe(true);

    // 4. Sandboxed legacy asset
    const lessonAsset = coursesBody.courses[0].versions[0].legacyAssets.find(
      (asset: { kind: string }) => asset.kind === "lesson"
    );
    const legacy = await app.inject({ method: "GET", url: `/api/courses/${COURSE_ID}/legacy/${lessonAsset.id}` });
    expect(legacy.statusCode).toBe(200);
    expect(legacy.headers["content-security-policy"]).toContain("sandbox");
    expect(legacy.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(legacy.body).toContain("V1 学习记录 · JLPT N5");

    // 5. Source files are byte-for-byte unchanged
    const after = await snapshotFiles(dataRoot);
    for (const [name, buffer] of before) {
      expect(after.get(name)?.equals(buffer)).toBe(true);
    }

    await app.close();
  });

  it("serves the built web app for application routes while API 404s stay JSON", async () => {
    const dataRoot = await createDataFixture();
    const catalog = new FileCourseCatalog(dataRoot);

    const webRoot = await makeTempDir("learning-studio-acceptance-web-");
    await writeFile(
      join(webRoot, "index.html"),
      '<!doctype html><html lang="zh-CN"><title>Learning Studio</title><div id="root">app shell</div></html>',
      "utf8"
    );

    const app = await buildServer({ catalog, webRoot });

    const root = await app.inject({ method: "GET", url: "/" });
    expect(root.statusCode).toBe(200);
    expect(root.headers["content-type"]).toContain("text/html");
    expect(root.body).toContain("app shell");

    const deepLink = await app.inject({ method: "GET", url: "/learn/courses" });
    expect(deepLink.statusCode).toBe(200);
    expect(deepLink.body).toContain("app shell");

    const apiMiss = await app.inject({ method: "GET", url: "/api/no-such-endpoint" });
    expect(apiMiss.statusCode).toBe(404);
    expect(apiMiss.headers["content-type"]).toContain("application/json");
    expect(apiMiss.json()).toEqual({ code: "NOT_FOUND" });

    await app.close();
  });
});
