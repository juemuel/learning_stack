import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";

const JLPT_STATE = {
  course: "JLPT N5 日语渐进式学习课程",
  courseId: "@jlpt-n5",
  coursePath: "data/languages/japanese/jlpt-n5",
  state: "current",
  currentVersion: "v1",
  totalVersions: 20,
  versions: [
    {
      id: "v1",
      title: "课程导学与学习方法",
      status: "reviewing",
      learnMd: "docs/v1_learn.md",
      summaryMd: "docs/v1_summary.md",
      learnHtml: "docs/v1_learn.html",
      summaryHtml: "docs/v1_summary.html"
    },
    {
      id: "v2",
      title: "平假名基础",
      status: "planned",
      learnHtml: "docs/v2_learn.html",
      summaryHtml: "docs/v2_summary.html"
    }
  ]
};

const LEARN_HTML = `<!doctype html><html lang="zh-CN"><head><title>V1 学习记录 · JLPT N5</title></head><body><h1>V1 课程导学</h1></body></html>`;

const tempRoots: string[] = [];

async function createJlptFixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "learning-studio-catalog-"));
  tempRoots.push(root);
  const docs = join(root, "languages", "japanese", "jlpt-n5", "docs");
  await mkdir(docs, { recursive: true });
  await writeFile(join(docs, "course-state.json"), JSON.stringify(JLPT_STATE, null, 2), "utf8");
  await writeFile(join(docs, "progress.html"), "<!doctype html><title>进度</title>", "utf8");
  await writeFile(join(docs, "v1_learn.html"), LEARN_HTML, "utf8");
  await writeFile(join(docs, "v1_summary.html"), "<!doctype html><title>V1 总结</title>", "utf8");
  return root;
}

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

describe("FileCourseCatalog", () => {
  it("discovers a course with normalized state, versions, and legacy assets", async () => {
    const root = await createJlptFixture();
    const catalog = new FileCourseCatalog(root);
    const snapshot = await catalog.scan();

    expect(snapshot.courses).toHaveLength(1);
    expect(snapshot.courses[0]).toMatchObject({
      id: "languages--japanese--jlpt-n5",
      title: "JLPT N5 日语渐进式学习课程",
      sourcePath: "languages/japanese/jlpt-n5",
      status: "in-progress",
      currentVersion: "v1",
      warningCount: 2
    });
    expect(snapshot.courses[0].versions[0]).toMatchObject({
      id: "v1",
      title: "课程导学与学习方法",
      status: "reviewing"
    });
    expect(snapshot.courses[0].versions.map((v) => v.id)).toEqual(["v1", "v2"]);
    expect(snapshot.courses[0].legacyAssets.map((a) => a.kind)).toEqual(["progress"]);
    expect(Number.isNaN(Date.parse(snapshot.scannedAt))).toBe(false);
  });

  it("exposes existing version HTML as lesson and summary assets", async () => {
    const root = await createJlptFixture();
    const catalog = new FileCourseCatalog(root);
    const snapshot = await catalog.scan();

    expect(snapshot.courses[0].versions[0].legacyAssets.map((a) => a.kind)).toEqual(["lesson", "summary"]);
    expect(snapshot.courses[0].versions[0].legacyAssets.every((a) => a.versionId === "v1")).toBe(true);
    expect(snapshot.courses[0].versions[0].legacyAssets.every((a) => a.id.length > 0)).toBe(true);

    expect(snapshot.courses[0].versions[1].legacyAssets).toEqual([]);
  });

  it("reports missing referenced HTML as MISSING_LEGACY_FILE", async () => {
    const root = await createJlptFixture();
    const catalog = new FileCourseCatalog(root);
    const snapshot = await catalog.scan();

    expect(snapshot.warnings).toHaveLength(2);
    for (const warning of snapshot.warnings) {
      expect(warning).toMatchObject({
        code: "MISSING_LEGACY_FILE",
        courseId: "languages--japanese--jlpt-n5"
      });
      expect(["docs/v2_learn.html", "docs/v2_summary.html"]).toContain(warning.path);
    }
  });

  it("resolves legacy assets only through discovered ids", async () => {
    const root = await createJlptFixture();
    const catalog = new FileCourseCatalog(root);
    const snapshot = await catalog.scan();

    const learnAsset = snapshot.courses[0].versions[0].legacyAssets.find((a) => a.kind === "lesson");
    expect(learnAsset).toBeDefined();

    const resolved = await catalog.getLegacyAsset("languages--japanese--jlpt-n5", learnAsset!.id);
    expect(resolved).toMatchObject({
      id: learnAsset!.id,
      courseId: "languages--japanese--jlpt-n5",
      contentType: "text/html; charset=utf-8"
    });
    const html = await readFile(resolved!.absolutePath, "utf8");
    expect(html).toContain("V1 课程导学");

    expect(await catalog.getLegacyAsset("languages--japanese--jlpt-n5", "does-not-exist")).toBeNull();
    expect(await catalog.getLegacyAsset("unknown--course", learnAsset!.id)).toBeNull();
    expect(await catalog.getLegacyAsset("languages--japanese--jlpt-n5", "../../course-state.json")).toBeNull();
    expect(await catalog.getLegacyAsset("languages--japanese--jlpt-n5", "..%2F..%2Fcourse-state.json")).toBeNull();
  });

  it("lazily builds its index when queried before scan", async () => {
    const root = await createJlptFixture();
    const catalog = new FileCourseCatalog(root);

    const course = await catalog.getCourse("languages--japanese--jlpt-n5");
    expect(course).not.toBeNull();
    expect(course?.versions).toHaveLength(2);
    expect(await catalog.getCourse("missing--course")).toBeNull();
  });

  it("keeps scanning when one course has an invalid state file", async () => {
    const root = await mkdtemp(join(tmpdir(), "learning-studio-catalog-"));
    tempRoots.push(root);

    const brokenDocs = join(root, "alpha", "course", "docs");
    await mkdir(brokenDocs, { recursive: true });
    await writeFile(join(brokenDocs, "course-state.json"), "{ this is not json", "utf8");
    await writeFile(join(brokenDocs, "progress.html"), "<!doctype html><title>alpha progress</title>", "utf8");

    const validDocs = join(root, "beta", "course", "docs");
    await mkdir(validDocs, { recursive: true });
    await writeFile(
      join(validDocs, "course-state.json"),
      JSON.stringify({ course: "Beta Course", state: "teaching", currentVersion: "v1", versions: [{ id: "v1", title: "One", status: "completed" }] }),
      "utf8"
    );

    const catalog = new FileCourseCatalog(root);
    const snapshot = await catalog.scan();

    expect(snapshot.courses.map((c) => c.id)).toEqual(["alpha--course", "beta--course"]);
    const alpha = snapshot.courses[0];
    expect(alpha).toMatchObject({ title: "alpha--course", status: "not-started", currentVersion: null, warningCount: 1 });
    expect(alpha.versions).toEqual([]);
    const beta = snapshot.courses[1];
    expect(beta).toMatchObject({ title: "Beta Course", status: "in-progress", currentVersion: "v1", warningCount: 0 });
    expect(beta.versions[0]).toMatchObject({ id: "v1", status: "reviewing" });
    expect(snapshot.warnings).toEqual([
      expect.objectContaining({ code: "INVALID_STATE_FILE", courseId: "alpha--course" })
    ]);
  });

  it("returns an empty snapshot for a missing data root", async () => {
    const catalog = new FileCourseCatalog(join(tmpdir(), "learning-studio-no-such-root"));
    const snapshot = await catalog.scan();
    expect(snapshot.courses).toEqual([]);
    expect(snapshot.warnings).toEqual([]);
  });

  describe("hostile course state files", () => {
    function hostileState(learnHtml: string) {
      return {
        course: "Hostile Course",
        state: "teaching",
        currentVersion: "v1",
        versions: [{ id: "v1", title: "Trap", status: "planned", learnHtml }]
      };
    }

    async function createHostileFixture(): Promise<{ root: string; courseRoot: string; docs: string }> {
      const root = await mkdtemp(join(tmpdir(), "learning-studio-hostile-"));
      tempRoots.push(root);
      const courseRoot = join(root, "evil", "course");
      const docs = join(courseRoot, "docs");
      await mkdir(docs, { recursive: true });
      const secretDir = join(root, "outside");
      await mkdir(secretDir, { recursive: true });
      await writeFile(join(secretDir, "secret.html"), "SECRET OUTSIDE COURSE ROOT", "utf8");
      return { root, courseRoot, docs };
    }

    async function writeState(docs: string, learnHtml: string): Promise<void> {
      await writeFile(join(docs, "course-state.json"), JSON.stringify(hostileState(learnHtml)), "utf8");
    }

    async function expectAssetRejected(root: string, learnHtml: string): Promise<void> {
      const catalog = new FileCourseCatalog(root);
      const snapshot = await catalog.scan();
      expect(snapshot.courses).toHaveLength(1);
      const course = snapshot.courses[0];
      expect(course.versions[0].legacyAssets).toEqual([]);
      const posixLearnHtml = learnHtml.replaceAll("\\", "/");
      expect(
        snapshot.warnings.some(
          (warning) => warning.code === "MISSING_LEGACY_FILE" && warning.path === posixLearnHtml
        )
      ).toBe(true);
    }

    it("rejects relative paths that escape the course root with ../", async () => {
      const { root, docs } = await createHostileFixture();
      const learnHtml = "../../outside/secret.html";
      await writeState(docs, learnHtml);
      await expectAssetRejected(root, learnHtml);
    });

    it("rejects absolute paths", async () => {
      const { root, docs } = await createHostileFixture();
      const learnHtml = join(root, "outside", "secret.html");
      await writeState(docs, learnHtml);
      await expectAssetRejected(root, learnHtml);
    });

    it("rejects sibling directories whose name is a prefix of the course root", async () => {
      const { root, courseRoot, docs } = await createHostileFixture();
      const siblingDir = join(root, "evil", "course-evil");
      await mkdir(siblingDir, { recursive: true });
      await writeFile(join(siblingDir, "secret.html"), "SECRET SIBLING", "utf8");
      const learnHtml = "../course-evil/secret.html";
      await writeState(docs, learnHtml);
      expect(courseRoot).toBeTruthy();
      await expectAssetRejected(root, learnHtml);
    });

    it("rejects assets reached through a symlink or junction inside the course", async () => {
      const { root, docs } = await createHostileFixture();
      const secretDir = join(root, "outside");
      const linkPath = join(docs, "link");
      const linkType = process.platform === "win32" ? "junction" : "dir";
      try {
        await symlink(secretDir, linkPath, linkType);
      } catch {
        // Environments without symlink permission cannot exercise this guarantee.
        return;
      }

      const learnHtml = "docs/link/secret.html";
      await writeState(docs, learnHtml);
      await expectAssetRejected(root, learnHtml);

      const catalog = new FileCourseCatalog(root);
      const course = await catalog.getCourse("evil--course");
      const assetIds = [
        ...(course?.legacyAssets ?? []),
        ...(course?.versions.flatMap((version) => version.legacyAssets) ?? [])
      ].map((asset) => asset.id);
      for (const assetId of assetIds) {
        expect(await catalog.getLegacyAsset("evil--course", assetId)).toBeNull();
      }
    });
  });
});
