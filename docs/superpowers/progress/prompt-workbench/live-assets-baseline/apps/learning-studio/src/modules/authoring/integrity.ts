import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import type { IntegrityCourseResult, IntegrityResult } from "../../shared/api-contracts.js";
import type { PublishedManifest } from "../../shared/authoring-contracts.js";
import { PublishedStore } from "./published-store.js";
import { readJson } from "./fs-utils.js";

const MANIFEST_FILE = "manifest.json";

function isPathSafe(relativePath: string): boolean {
  if (relativePath.length === 0) return false;
  if (relativePath.startsWith("/") || /^[A-Za-z]:/.test(relativePath)) return false;
  const normalized = relativePath.split(/[\\/]/).filter((part) => part !== "");
  if (normalized.some((part) => part === ".." || part === ".")) return false;
  return normalized.join("/") === relativePath.replaceAll("\\", "/");
}

/** Verify one revision directory. Returns errors; non-empty means broken. */
async function checkRevision(
  courseId: string,
  revisionId: string,
  revDir: string,
  manifest: PublishedManifest
): Promise<string[]> {
  const errors: string[] = [];

  if (manifest.course.id !== courseId) {
    errors.push(`course.id "${manifest.course.id}" does not match course directory "${courseId}"`);
  }
  if (manifest.contentRevisionId !== revisionId) {
    errors.push(`contentRevisionId "${manifest.contentRevisionId}" does not match directory "${revisionId}"`);
  }

  const revReal = await realpath(revDir).catch(() => null);
  const seenPaths = new Set<string>();
  for (const entry of manifest.files) {
    if (!isPathSafe(entry.path)) {
      errors.push(`file path "${entry.path}" is not a safe relative path (escape attempt)`);
      continue;
    }
    if (seenPaths.has(entry.path)) {
      errors.push(`duplicate file path "${entry.path}"`);
      continue;
    }
    seenPaths.add(entry.path);

    const abs = resolve(revDir, ...entry.path.split("/"));
    const real = await realpath(abs).catch(() => null);
    if (real === null) {
      errors.push(`file "${entry.path}" is missing`);
      continue;
    }
    if (revReal === null || (real !== revReal && !real.startsWith(revReal + sep))) {
      errors.push(`file "${entry.path}" resolves outside the revision (symlink/junction escape)`);
      continue;
    }
    const content = await readFile(real);
    if (content.byteLength !== entry.size) errors.push(`file "${entry.path}" size mismatch`);
    const actualHash = createHash("sha256").update(content).digest("hex");
    if (actualHash !== entry.sha256) errors.push(`file "${entry.path}" sha256 mismatch`);
  }

  // Orphan files: everything in the revision except manifest.json must be declared.
  const allEntries = await readdir(revDir, { recursive: true });
  for (const rel of allEntries) {
    if (rel === MANIFEST_FILE) continue;
    const norm = rel.replaceAll("\\", "/");
    if (seenPaths.has(norm)) continue;
    const stats = await lstat(join(revDir, rel)).catch(() => null);
    if (stats?.isDirectory()) continue;
    errors.push(`undeclared file "${norm}" (orphan)`);
  }

  return errors;
}

/** Full-library integrity check over every published course. */
export async function checkPublishedIntegrity(publishedRoot: string): Promise<IntegrityResult> {
  const store = new PublishedStore(publishedRoot);
  const courseDirs = await readdir(publishedRoot, { withFileTypes: true }).catch(() => []);
  const results: IntegrityCourseResult[] = [];

  for (const entry of courseDirs) {
    if (!entry.isDirectory()) continue;
    const courseId = entry.name;
    const pointer = await store.readPointer(courseId);
    const warnings: string[] = [];
    const errors: string[] = [];

    const revisions = await store.listRevisions(courseId);
    if (pointer.revisionId && !revisions.includes(pointer.revisionId)) {
      errors.push(`current pointer "${pointer.revisionId}" does not exist`);
    }

    // Non-contiguous revision numbers are a warning only.
    const numbers = revisions.map((rev) => Number(rev.replace("rev-", ""))).sort((a, b) => a - b);
    for (let i = 1; i < numbers.length; i += 1) {
      if (numbers[i] !== numbers[i - 1] + 1) {
        warnings.push(`non-contiguous revision numbering (${numbers[i - 1]} -> ${numbers[i]})`);
      }
    }

    for (const rev of revisions) {
      const manifest = await readJson<PublishedManifest>(join(publishedRoot, courseId, rev, MANIFEST_FILE));
      if (manifest === null) {
        errors.push(`revision "${rev}" has no parseable manifest`);
        continue;
      }
      errors.push(...(await checkRevision(courseId, rev, join(publishedRoot, courseId, rev), manifest)));
    }

    results.push({ courseId, ok: errors.length === 0, warnings, errors });
  }

  return { courses: results };
}
