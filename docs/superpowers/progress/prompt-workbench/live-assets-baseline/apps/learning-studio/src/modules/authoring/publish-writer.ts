import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CourseDraft, PublishedManifest } from "../../shared/authoring-contracts.js";
import { sha256Hex } from "./fs-utils.js";

export interface PublishWriterInput {
  publishedRoot: string;
  courseId: string;
  revisionId: string;
  draft: CourseDraft;
  files: Map<string, Buffer>;
  idempotency: { key: string; requestHash: string };
  publishedAt: string;
}

/**
 * Writes a self-contained immutable revision package: build into a temp dir
 * (.publishing-<courseId>-<uuid>), then atomically rename it to rev-N. If a
 * rev-N already exists the rename throws — packages are immutable and a second
 * writer must never overwrite.
 */
export async function writePublishedRevision(input: PublishWriterInput): Promise<void> {
  const { publishedRoot, courseId, revisionId, draft, files, idempotency, publishedAt } = input;
  const courseDir = join(publishedRoot, courseId);
  await mkdir(courseDir, { recursive: true });

  const tempDir = join(courseDir, `.publishing-${courseId}-${randomUUID()}`);
  await mkdir(tempDir, { recursive: true });

  const manifestFiles: PublishedManifest["files"] = [];
  for (const [path, buffer] of files) {
    const abs = join(tempDir, path);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, buffer);
    manifestFiles.push({ path, size: buffer.byteLength, sha256: sha256Hex(buffer) });
  }

  const manifest: PublishedManifest = {
    schemaVersion: 1,
    contentRevisionId: revisionId,
    draftRevision: draft.draftRevision,
    idempotency,
    publishedAt,
    course: {
      id: draft.id,
      title: draft.title,
      description: draft.description,
      language: draft.language,
      layoutPreset: draft.layoutPreset,
      modules: draft.modules
    },
    files: manifestFiles.sort((a, b) => a.path.localeCompare(b.path))
  };

  await writeFile(join(tempDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  await rename(tempDir, join(courseDir, revisionId));
}
