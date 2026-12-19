import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { Dirent } from "node:fs";
import { join } from "node:path";
import type { IntegrityCourseResult } from "../../shared/api-contracts.js";
import type {
  ActivationIdentity,
  SyllabusCourseRecord,
  SyllabusCurrentPointer,
  SyllabusDraft,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import { atomicWriteJson, readJson, sha256Hex, renameWithRetry} from "../authoring/fs-utils.js";
import {
  parseSyllabusDraft,
  parseSyllabusRevisionContent,
  syllabusCurrentPointerSchema,
  syllabusManifestSchema
} from "./syllabus-schema.js";

const REV_DIR_RE = /^rev-\d+$/;
const TEMP_DIR_PREFIX = ".activating-";
const COURSE_DIR_RE = /^[a-z0-9][a-z0-9-]*$/;

/**
 * S-A 大纲存储（spec §14.2 `.learning-studio/syllabus/<courseId>/`）：
 * course.json（Course 容器记录）、draft.json（未激活工作副本）、
 * current.json（激活大纲指针 + 乐观令牌 + activation identity）、
 * rev-N/{manifest.json,content.json}（不可变修订包，.activating-<eventId>/ 临时目录
 * → 校验 → 原子 rename，同 publish-writer 的 .publishing-* 模式，spec §5.7
 * 「指针绝不指向不存在包」）。复用 authoring 的 atomicWriteJson/readJson/sha256Hex
 * 原语与 PublishedStore 的指针 + rev-N 模式（§12#4），不改动 authoring 原实现。
 */
export class SyllabusStore {
  constructor(readonly syllabusRoot: string, readonly versionsRoot: string) {}

  private courseDir(courseId: string): string {
    return join(this.syllabusRoot, courseId);
  }

  private courseFile(courseId: string, name: string): string {
    return join(this.courseDir(courseId), name);
  }

  // ---- course 容器记录 ----

  async createCourse(record: SyllabusCourseRecord): Promise<boolean> {
    await mkdir(this.syllabusRoot, { recursive: true }); // 首次创建时 syllabusRoot 可能不存在（v2 修复 ENOENT）
    const dir = this.courseDir(record.courseId);
    try {
      await mkdir(dir, { recursive: false });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
    await atomicWriteJson(this.courseFile(record.courseId, "course.json"), record);
    return true;
  }

  async readCourse(courseId: string): Promise<SyllabusCourseRecord | null> {
    return readJson<SyllabusCourseRecord>(this.courseFile(courseId, "course.json"));
  }

  async saveCourse(record: SyllabusCourseRecord): Promise<void> {
    await mkdir(this.courseDir(record.courseId), { recursive: true });
    await atomicWriteJson(this.courseFile(record.courseId, "course.json"), record);
  }

  // ---- draft（未激活工作副本）----

  async readDraft(courseId: string): Promise<SyllabusDraft | null> {
    // 兼容归一化（2026-09-14）：legacy teachingNorms 读取即转 Contract，不写回磁盘
    return parseSyllabusDraft(await readJson<SyllabusDraft>(this.courseFile(courseId, "draft.json")));
  }

  async writeDraft(courseId: string, draft: SyllabusDraft): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.courseFile(courseId, "draft.json"), draft);
  }

  async deleteDraft(courseId: string): Promise<void> {
    await rm(this.courseFile(courseId, "draft.json"), { force: true });
  }

  // ---- current.json 指针 ----

  /**
   * 读 current.json 指针（v2 复审收口：fail-closed）：
   * - 文件不存在（ENOENT）→ 空指针（从未激活，合法态）；
   * - 文件存在但不可解析 / schema 不符 / 其他 I/O 失败 → **抛错**。
   *   此前损坏会被当成空指针，可能让激活绕过乐观令牌覆盖既有状态。
   */
  async readCurrentPointer(courseId: string): Promise<SyllabusCurrentPointer> {
    const file = this.courseFile(courseId, "current.json");
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { syllabusRevisionId: null, revisionNumber: null, activation: null };
      }
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`current.json 损坏（无法解析）：${file}`);
    }
    const pointer = syllabusCurrentPointerSchema.safeParse(parsed);
    if (!pointer.success) {
      throw new Error(`current.json 损坏（schema 不符）：${file}`);
    }
    return pointer.data;
  }

  async writeCurrentPointer(courseId: string, pointer: SyllabusCurrentPointer): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.courseFile(courseId, "current.json"), pointer);
  }

  // ---- rev-N 不可变修订包（临时目录 → 校验 → 原子 rename）----

  async listRevisions(courseId: string): Promise<string[]> {
    try {
      const entries = await readdir(this.courseDir(courseId), { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && REV_DIR_RE.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => Number(a.replace("rev-", "")) - Number(b.replace("rev-", "")));
    } catch {
      return [];
    }
  }

  async nextRevisionNumber(courseId: string): Promise<number> {
    const revisions = await this.listRevisions(courseId);
    const max = revisions.length === 0 ? 0 : Number(revisions[revisions.length - 1].replace("rev-", ""));
    return max + 1;
  }

  async revisionExists(courseId: string, revisionId: string): Promise<boolean> {
    if (!REV_DIR_RE.test(revisionId)) return false;
    return (await readJson<SyllabusManifest>(join(this.courseDir(courseId), revisionId, "manifest.json"))) !== null;
  }

  /**
   * 原子写 rev-N 包（v2 修订，spec §5.7/§12#4）：在 `.activating-<eventId>/` 写完整
   * content.json + manifest.json（sha256 对实际写入字节计算）→ 读回实际字节校验身份与
   * 完整性 → 原子 rename 为 rev-N。同 eventId 的崩溃残留临时目录先清除再重写；
   * rev-N 已存在则抛错（不可变）。全部成功才对外可见，绝不留下无 manifest 的半包。
   */
  async writeRevisionPackage(
    courseId: string,
    revisionId: string,
    content: SyllabusRevisionContent,
    activation: ActivationIdentity,
    baseSyllabusRevisionId: string | null,
    courseTitle: string
  ): Promise<SyllabusManifest> {
    if (!REV_DIR_RE.test(revisionId)) throw new Error(`invalid revision id: ${revisionId}`);
    await mkdir(this.syllabusRoot, { recursive: true });
    const courseDir = this.courseDir(courseId);
    await mkdir(courseDir, { recursive: true });
    if (await this.revisionExists(courseId, revisionId)) {
      throw new Error(`revision already exists: ${revisionId}`);
    }

    const tempDir = join(courseDir, `${TEMP_DIR_PREFIX}${activation.eventId}`);
    await rm(tempDir, { recursive: true, force: true }); // 同一事件重试的残留
    await mkdir(tempDir, { recursive: false });

    const contentBytes = Buffer.from(JSON.stringify(content, null, 2), "utf8");
    const manifest: SyllabusManifest = {
      schemaVersion: 1,
      revisionId,
      syllabusRevisionId: activation.targetSyllabusRevisionId,
      revisionNumber: Number(revisionId.replace("rev-", "")),
      courseId,
      courseTitle, // title 随不可变包留存：崩溃恢复由此修复 course.json（v2 评审修复）
      activation,
      baseSyllabusRevisionId,
      activatedAt: new Date().toISOString(),
      contentSha256: sha256Hex(contentBytes),
      // Task 4：与 content.contractRevisionId 同源写入（无绑定 = 不写字段，不伪造历史）
      ...(content.contractRevisionId === undefined ? {} : { contractRevisionId: content.contractRevisionId })
    };
    await writeFile(join(tempDir, "content.json"), contentBytes);
    await writeFile(join(tempDir, "manifest.json"), Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));

    // 校验：读回实际字节，包完整、身份与 sha 一致；任何不符都不 rename（半包只可能是 temp 残留）
    const reread = await this.readPackage(tempDir);
    const rereadSha = await this.contentSha256Of(join(tempDir, "content.json"));
    if (
      reread === null ||
      rereadSha === null ||
      rereadSha !== reread.manifest.contentSha256 ||
      reread.manifest.activation.eventId !== activation.eventId ||
      reread.manifest.revisionId !== revisionId ||
      reread.manifest.courseId !== courseId
    ) {
      throw new Error(`revision package verification failed: ${revisionId}`);
    }

    await renameWithRetry(tempDir, join(courseDir, revisionId)); // 原子可见；目标已存在时失败 → 不可变
    return manifest;
  }

  async readRevision(
    courseId: string,
    revisionId: string
  ): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    return this.readPackage(join(this.courseDir(courseId), revisionId));
  }

  /** 仅读并解析 rev-N 包的 manifest（不读 content.json）。孤儿包隔离 / 启动扫描 / 完整性诊断用。 */
  async readManifest(courseId: string, revisionId: string): Promise<SyllabusManifest | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    const raw = await readJson<SyllabusManifest>(join(this.courseDir(courseId), revisionId, "manifest.json"));
    if (raw === null) return null;
    const parsed = syllabusManifestSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  /** rev-N 包 content.json **实际字节**的 sha256（对账/完整性用；读取失败 → null）。 */
  async contentSha256(courseId: string, revisionId: string): Promise<string | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    return this.contentSha256Of(join(this.courseDir(courseId), revisionId, "content.json"));
  }

  private async contentSha256Of(filePath: string): Promise<string | null> {
    try {
      return sha256Hex(await readFile(filePath));
    } catch {
      return null;
    }
  }

  private async readPackage(dir: string): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    const rawManifest = await readJson<SyllabusManifest>(join(dir, "manifest.json"));
    if (rawManifest === null) return null;
    const manifest = syllabusManifestSchema.safeParse(rawManifest);
    if (!manifest.success) return null;
    // 兼容归一化（2026-09-14）：rev-N 内容读取即转规范形态，不写回历史包
    const content = parseSyllabusRevisionContent(await readJson<SyllabusRevisionContent>(join(dir, "content.json")));
    if (content === null) return null;
    // Task 4：绑定一致性——manifest 与 content 的 contractRevisionId 同源（都缺省 = 历史包，合法）
    if ((manifest.data.contractRevisionId ?? undefined) !== (content.contractRevisionId ?? undefined)) return null;
    return { manifest: manifest.data, content };
  }

  // ---- 快照探针（S-A 恒 false；供 SYLLABUS_LOCKED 与交错顺序测试注入已提交快照）----

  /**
   * 是否存在**完整、已提交**的 Version 快照（v2 修订：任意中间目录不算；
   * v2 复审收口：fail-closed）。
   * spec §14.2 布局 versions/&lt;courseId&gt;/&lt;syllabusRevisionId&gt;/&lt;blueprintId&gt;/snap-xxx/manifest.json；
   * 已提交 = manifest 可读且含非空 metadata.snapshotId（spec §7.1）。
   * - versions/&lt;courseId&gt; 不存在（ENOENT）→ false（从未生成）；
   * - 其他 I/O 失败（含路径被文件占用等）→ **抛错**，不再当作「无快照」绕过 SYLLABUS_LOCKED；
   * - manifest.json 存在但不可解析 → **true**（无法排除是已提交快照，按锁定处理）。
   * S-A 无生成，恒由测试注入。
   */
  async hasAnySnapshot(courseId: string): Promise<boolean> {
    const courseRoot = join(this.versionsRoot, courseId);
    let top: Dirent[];
    try {
      top = await readdir(courseRoot, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
    for (const rev of top) {
      if (!rev.isDirectory()) continue;
      const bpEntries = await readdir(join(courseRoot, rev.name), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (bpEntries === null) continue;
      for (const bp of bpEntries) {
        if (!bp.isDirectory()) continue;
        const snapEntries = await readdir(join(courseRoot, rev.name, bp.name), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (snapEntries === null) continue;
        for (const snap of snapEntries) {
          if (!snap.isDirectory()) continue;
          const manifestPath = join(courseRoot, rev.name, bp.name, snap.name, "manifest.json");
          let raw: string;
          try {
            raw = await readFile(manifestPath, "utf8");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; // 无 manifest 的目录不算已提交
            throw error;
          }
          let manifest: { metadata?: { snapshotId?: unknown } };
          try {
            manifest = JSON.parse(raw) as { metadata?: { snapshotId?: unknown } };
          } catch {
            return true; // 存在但不可解析 → 无法排除是已提交快照 → 按有快照（锁定）处理
          }
          if (typeof manifest.metadata?.snapshotId === "string" && manifest.metadata.snapshotId !== "") {
            return true;
          }
        }
      }
    }
    return false;
  }

  // ---- 扫描 / 清理 / 完整性 ----

  async listCourseIds(): Promise<string[]> {
    try {
      const entries = await readdir(this.syllabusRoot, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && COURSE_DIR_RE.test(entry.name))
        .map((entry) => entry.name)
        .sort();
    } catch {
      return [];
    }
  }

  /** 清理残留的 .activating-* 临时目录（崩溃残留），返回清理数量。 */
  async cleanupTempDirs(courseId: string): Promise<number> {
    let removed = 0;
    try {
      const entries = await readdir(this.courseDir(courseId), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && entry.name.startsWith(TEMP_DIR_PREFIX)) {
          await rm(join(this.courseDir(courseId), entry.name), { recursive: true, force: true });
          removed += 1;
        }
      }
    } catch {
      // 课程目录不存在 → 无残留可清
    }
    return removed;
  }

  /** S-A 完整性（spec §14.4 大纲指针 + rev 包）：指针 ∈ rev 列表；每个包 manifest 可读且 content.json 实际字节 sha 匹配。 */
  async checkCourseIntegrity(courseId: string): Promise<IntegrityCourseResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const pointer = await this.readCurrentPointer(courseId);
    const revisions = await this.listRevisions(courseId);

    if (pointer.syllabusRevisionId === null) {
      if (revisions.length > 0) errors.push("current.json is null but revision packages exist");
    } else if (pointer.revisionNumber === null || !revisions.includes(`rev-${pointer.revisionNumber}`)) {
      errors.push("current.json points to a missing revision package");
    }

    for (const revisionId of revisions) {
      const manifest = await this.readManifest(courseId, revisionId);
      if (manifest === null) {
        errors.push(`${revisionId} package is unreadable or schema-invalid`);
        continue;
      }
      const actual = await this.contentSha256(courseId, revisionId);
      if (actual === null || actual !== manifest.contentSha256) {
        errors.push(`${revisionId} content.json does not match manifest sha256`);
      }
    }
    return { courseId, ok: errors.length === 0, warnings, errors };
  }
}
