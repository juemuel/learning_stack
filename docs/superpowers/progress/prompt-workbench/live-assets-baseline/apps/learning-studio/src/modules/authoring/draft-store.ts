import { readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CourseDraft } from "../../shared/authoring-contracts.js";
import { courseDraftSchema } from "./draft-schema.js";
import { atomicWriteJson, readJson } from "./fs-utils.js";

/**
 * Persists CourseDraft as .learning-studio/drafts/<courseId>/draft.json plus
 * mounted lesson snapshots under .../lessons/<lessonId>.html. create() uses a
 * non-recursive mkdir so two concurrent creates for the same slug cannot both
 * succeed: the loser gets null.
 */
export class DraftStore {
  constructor(readonly draftsRoot: string) {}

  private courseDir(courseId: string): string {
    return join(this.draftsRoot, courseId);
  }

  private draftFile(courseId: string): string {
    return join(this.courseDir(courseId), "draft.json");
  }

  /** Returns the stored draft, or null when the directory already exists. */
  async create(courseId: string, draft: CourseDraft): Promise<CourseDraft | null> {
    await mkdir(this.draftsRoot, { recursive: true });
    try {
      await mkdir(this.courseDir(courseId));
    } catch {
      return null; // EEXIST — a concurrent create won the slug
    }
    try {
      await writeFile(this.draftFile(courseId), JSON.stringify(draft, null, 2), "utf8");
      return draft;
    } catch (error) {
      await rm(this.courseDir(courseId), { recursive: true, force: true });
      throw error;
    }
  }

  async get(courseId: string): Promise<CourseDraft | null> {
    const raw = await readJson<unknown>(this.draftFile(courseId));
    if (raw === null) return null;
    const parsed = courseDraftSchema.safeParse(raw);
    // zod 将 structured 内容的 file 推断为 string，而 CourseDraft 的
    // LessonContent 声明为模板字面量 `lessons/${string}.json`。
    // 窄化为 CourseDraft：模式已保证形状，运行时行为不变。
    return parsed.success ? (parsed.data as CourseDraft) : null;
  }

  async save(courseId: string, draft: CourseDraft): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.draftFile(courseId), draft);
  }

  async delete(courseId: string): Promise<void> {
    await rm(this.courseDir(courseId), { recursive: true, force: true });
  }

  async writeLessonFile(courseId: string, lessonId: string, html: string): Promise<void> {
    const file = join(this.courseDir(courseId), "lessons", `${lessonId}.html`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, html, "utf8");
  }

  async readLessonFile(courseId: string, lessonId: string): Promise<string | null> {
    try {
      return await readFile(join(this.courseDir(courseId), "lessons", `${lessonId}.html`), "utf8");
    } catch {
      return null;
    }
  }

  /** Synchronous existence check used by validation. */
  readLessonFileSync(courseId: string, lessonId: string): string | null {
    try {
      return readFileSync(join(this.courseDir(courseId), "lessons", `${lessonId}.html`), "utf8");
    } catch {
      return null;
    }
  }

  async removeLessonFile(courseId: string, lessonId: string): Promise<void> {
    await rm(join(this.courseDir(courseId), "lessons", `${lessonId}.html`), { force: true });
  }
}
