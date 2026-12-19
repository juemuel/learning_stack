import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { CurrentPointer, PublishedManifest } from "../../shared/authoring-contracts.js";
import { atomicWriteJson, readJson } from "./fs-utils.js";

export function revisionNumber(revisionId: string): number {
  return Number(revisionId.replace("rev-", ""));
}

export class PublishedStore {
  constructor(readonly publishedRoot: string) {}

  private courseDir(courseId: string): string {
    return join(this.publishedRoot, courseId);
  }

  private pointerFile(courseId: string): string {
    return join(this.courseDir(courseId), "current.json");
  }

  async readPointer(courseId: string): Promise<CurrentPointer> {
    const pointer = await readJson<CurrentPointer>(this.pointerFile(courseId));
    return pointer?.revisionId ? pointer : { revisionId: null, idempotency: null };
  }

  async writePointer(courseId: string, pointer: CurrentPointer): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.pointerFile(courseId), pointer);
  }

  async listRevisions(courseId: string): Promise<string[]> {
    try {
      const entries = await readdir(this.courseDir(courseId), { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && /^rev-\d+$/.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => revisionNumber(a) - revisionNumber(b));
    } catch {
      return [];
    }
  }

  async readManifest(courseId: string, revisionId: string): Promise<PublishedManifest | null> {
    if (!/^rev-\d+$/.test(revisionId)) return null;
    return readJson<PublishedManifest>(join(this.courseDir(courseId), revisionId, "manifest.json"));
  }
}
