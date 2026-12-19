import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type {
  CatalogSnapshot,
  CourseCatalog,
  CourseSummary,
  CourseVersionSummary,
  ImportWarning,
  LegacyAssetSummary,
  ResolvedLegacyAsset
} from "../../shared/api-contracts.js";
import { normalizeCourseState } from "./normalize-course-state.js";

/**
 * Stable course ID derived from the course-relative path (e.g.
 * "languages/japanese/jlpt-n5" -> "languages--japanese--jlpt-n5").
 * Never derived from display titles, legacy @-ids, or array indexes.
 */
export function createCourseId(relativeCoursePath: string): string {
  return relativeCoursePath
    .replaceAll("\\", "/")
    .split("/")
    .filter((segment) => segment.length > 0)
    .join("--");
}

/** Stable, opaque legacy asset ID: a truncated SHA-256 of courseId + relative path. */
export function createLegacyAssetId(courseId: string, relativePath: string): string {
  return createHash("sha256")
    .update(`${courseId}\0${relativePath.replaceAll("\\", "/")}`)
    .digest("base64url")
    .slice(0, 22);
}

const STATE_FILE_NAME = "course-state.json";
const DOCS_DIR_NAME = "docs";
const PROGRESS_ASSET_PATH = "docs/progress.html";

interface ScannedCourse {
  summary: CourseSummary;
  assets: Map<string, ResolvedLegacyAsset>;
}

function toPosixPath(path: string): string {
  return path.replaceAll("\\", "/");
}

async function isFile(absolutePath: string): Promise<boolean> {
  try {
    return (await stat(absolutePath)).isFile();
  } catch {
    return false;
  }
}

export class FileCourseCatalog implements CourseCatalog {
  private index: Map<string, ScannedCourse> | null = null;

  constructor(private readonly dataRoot: string) {}

  async scan(): Promise<CatalogSnapshot> {
    const warnings: ImportWarning[] = [];
    const courses: ScannedCourse[] = [];

    for (const stateFilePath of await this.findStateFiles(this.dataRoot)) {
      const courseRoot = dirname(dirname(stateFilePath));
      const sourcePath = toPosixPath(relative(this.dataRoot, courseRoot));
      const courseId = createCourseId(sourcePath);
      const scanned = await this.scanCourse({ courseId, courseRoot, sourcePath, stateFilePath, warnings });
      courses.push(scanned);
    }

    courses.sort((a, b) => a.summary.id.localeCompare(b.summary.id));
    this.index = new Map(courses.map((course) => [course.summary.id, course]));

    for (const course of courses) {
      course.summary.warningCount = warnings.filter((warning) => warning.courseId === course.summary.id).length;
    }

    return {
      courses: courses.map((course) => course.summary),
      warnings,
      scannedAt: new Date().toISOString()
    };
  }

  async getCourse(courseId: string): Promise<CourseSummary | null> {
    await this.ensureIndex();
    return this.index?.get(courseId)?.summary ?? null;
  }

  async getLegacyAsset(courseId: string, assetId: string): Promise<ResolvedLegacyAsset | null> {
    await this.ensureIndex();
    return this.index?.get(courseId)?.assets.get(assetId) ?? null;
  }

  private async ensureIndex(): Promise<void> {
    if (this.index === null) {
      await this.scan();
    }
  }

  /**
   * Recursively collects files named course-state.json whose parent directory is "docs".
   * Symlinks are not followed to keep the scan inside the configured data root.
   */
  private async findStateFiles(root: string): Promise<string[]> {
    const stateFiles: string[] = [];

    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      return stateFiles;
    }

    for (const entry of entries) {
      const entryPath = join(root, entry.name);
      if (entry.isDirectory()) {
        stateFiles.push(...(await this.findStateFiles(entryPath)));
      } else if (entry.isFile() && entry.name === STATE_FILE_NAME && basename(dirname(entryPath)) === DOCS_DIR_NAME) {
        stateFiles.push(entryPath);
      }
    }

    return stateFiles;
  }

  private async scanCourse(context: {
    courseId: string;
    courseRoot: string;
    sourcePath: string;
    stateFilePath: string;
    warnings: ImportWarning[];
  }): Promise<ScannedCourse> {
    const { courseId, courseRoot, sourcePath, stateFilePath, warnings } = context;
    const assets = new Map<string, ResolvedLegacyAsset>();

    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(stateFilePath, "utf8"));
    } catch (error) {
      warnings.push({
        code: "INVALID_STATE_FILE",
        courseId,
        path: sourcePath,
        message: `course-state.json could not be read or parsed: ${error instanceof Error ? error.message : String(error)}`
      });
      parsed = null;
    }

    const normalized = parsed === null ? null : normalizeCourseState(parsed, sourcePath, courseId);
    if (normalized) {
      for (const warning of normalized.warnings) warnings.push(warning);
    }
    const state = normalized?.state ?? null;

    const courseTitle = state?.title ?? courseId;
    const legacyAssets: LegacyAssetSummary[] = [];

    const progressAsset = await this.registerHtmlAsset({
      courseId,
      courseRoot,
      relativePath: PROGRESS_ASSET_PATH,
      kind: "progress",
      label: `${courseTitle} · 学习进度`,
      warnWhenMissing: false,
      assets,
      warnings
    });
    if (progressAsset) legacyAssets.push(progressAsset);

    const versions: CourseVersionSummary[] = [];
    for (const version of state?.versions ?? []) {
      const versionAssets: LegacyAssetSummary[] = [];

      const lessonAsset = await this.registerHtmlAsset({
        courseId,
        courseRoot,
        relativePath: version.learnHtml,
        kind: "lesson",
        label: `${courseTitle} · ${version.id} ${version.title} 学习页`,
        versionId: version.id,
        assets,
        warnings
      });
      if (lessonAsset) versionAssets.push(lessonAsset);

      const summaryAsset = await this.registerHtmlAsset({
        courseId,
        courseRoot,
        relativePath: version.summaryHtml,
        kind: "summary",
        label: `${courseTitle} · ${version.id} ${version.title} 总结页`,
        versionId: version.id,
        assets,
        warnings
      });
      if (summaryAsset) versionAssets.push(summaryAsset);

      versions.push({
        id: version.id,
        title: version.title,
        status: version.status,
        legacyAssets: versionAssets
      });
    }

    return {
      summary: {
        id: courseId,
        title: courseTitle,
        sourcePath,
        status: state?.status ?? "not-started",
        currentVersion: state?.currentVersion ?? null,
        legacyAssets,
        versions,
        warningCount: 0
      },
      assets
    };
  }

  /**
   * Registers an HTML file referenced by a course state file. The referenced path is
   * resolved inside the course root only; anything that would escape it, or that does
   * not exist, produces a MISSING_LEGACY_FILE warning instead of a registered asset.
   */
  private async registerHtmlAsset(context: {
    courseId: string;
    courseRoot: string;
    relativePath: string | undefined;
    kind: LegacyAssetSummary["kind"];
    label: string;
    versionId?: string;
    /** false for convention-discovered files (progress.html): absence is not an import problem. */
    warnWhenMissing?: boolean;
    assets: Map<string, ResolvedLegacyAsset>;
    warnings: ImportWarning[];
  }): Promise<LegacyAssetSummary | null> {
    const { courseId, courseRoot, relativePath, kind, label, versionId, warnWhenMissing = true, assets, warnings } = context;
    if (!relativePath) return null;

    const normalized = toPosixPath(relativePath);
    const absolutePath = resolve(courseRoot, ...normalized.split("/"));
    const courseRootAbsolute = resolve(courseRoot);
    const staysInsideCourse =
      absolutePath === courseRootAbsolute || absolutePath.startsWith(courseRootAbsolute + sep);
    if (!staysInsideCourse) {
      warnings.push({
        code: "MISSING_LEGACY_FILE",
        courseId,
        path: normalized,
        message: `Legacy asset path "${normalized}" escapes the course directory and was not imported.`
      });
      return null;
    }

    if (!(await isFile(absolutePath))) {
      if (warnWhenMissing) {
        warnings.push({
          code: "MISSING_LEGACY_FILE",
          courseId,
          path: normalized,
          message: `Legacy asset "${normalized}" referenced by course-state.json was not found.`
        });
      }
      return null;
    }

    // Symlink defense: the lexical check above is defeated by a symlink or a
    // Windows junction planted inside the course tree (stat/readFile follow
    // links). Only the real paths may be compared, and only the verified real
    // path is ever registered for serving.
    let realAssetPath: string;
    try {
      const [realCourseRoot, realCandidate] = await Promise.all([
        realpath(courseRootAbsolute),
        realpath(absolutePath)
      ]);
      if (realCandidate !== realCourseRoot && !realCandidate.startsWith(realCourseRoot + sep)) {
        if (warnWhenMissing) {
          warnings.push({
            code: "MISSING_LEGACY_FILE",
            courseId,
            path: normalized,
            message: `Legacy asset path "${normalized}" resolves through a symlink or junction outside the course directory and was not imported.`
          });
        }
        return null;
      }
      realAssetPath = realCandidate;
    } catch {
      if (warnWhenMissing) {
        warnings.push({
          code: "MISSING_LEGACY_FILE",
          courseId,
          path: normalized,
          message: `Legacy asset "${normalized}" referenced by course-state.json was not found.`
        });
      }
      return null;
    }

    const id = createLegacyAssetId(courseId, normalized);
    assets.set(id, { id, courseId, absolutePath: realAssetPath, contentType: "text/html; charset=utf-8" });
    return versionId === undefined ? { id, kind, label } : { id, kind, label, versionId };
  }
}
