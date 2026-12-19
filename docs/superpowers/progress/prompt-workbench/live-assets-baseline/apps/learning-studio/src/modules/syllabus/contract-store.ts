import { CONTRACT_REVISION_ID_RE, COURSE_ID_RE } from "../../shared/version-contracts.js";
import { mkdir, readFile, rename, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ApprovedContract,
  ContractCurrentPointer,
  ContractDraftRecord,
  ContractRevisionContent,
  ContractRevisionManifest
} from "../../shared/syllabus-contracts.js";
import { atomicWriteJson, readJson, sha256Hex, renameWithRetry} from "../authoring/fs-utils.js";
import {
  contractApproveStampSchema,
  contractCurrentPointerSchema,
  contractDraftRecordSchema,
  contractRevisionContentSchema,
  contractRevisionManifestSchema
} from "./syllabus-schema.js";

/**
 * 课程 Contract 存储（spec 2026-09-21 §6.4/§13.1，布局沿用 S-A §14.2 约定）：
 *
 * ```text
 * <syllabusRoot>/<courseId>/contract/
 *   draft.json          # 工作草稿（原子单文件，可重复覆盖）
 *   current.json        # 指针：绝不指向不存在的包
 *   rev-N/              # 不可变批准包（manifest + content）
 *     manifest.json
 *     content.json
 * ```
 *
 * 「已确认 Contract、尚无大纲」是合法持久状态：draft 与 revision 完全独立于
 * SyllabusDraft（大纲草稿）存在，重启后由本 store 直接恢复。写入顺序保证崩溃
 * 安全：rev-N 包先完整落盘并通过读回校验，current 指针最后原子写入——崩溃只
 * 可能留下「已批准但指针未推进」的孤儿包（旧指针仍有效），绝不悬挂指针。
 */
const REV_DIR_RE = /^rev-\d+$/;
const TEMP_DIR_PREFIX = ".approving-";

export class ContractStore {
  constructor(readonly syllabusRoot: string) {}

  private courseDir(courseId: string): string {
    return join(this.syllabusRoot, courseId);
  }

  private contractDir(courseId: string): string {
    return join(this.courseDir(courseId), "contract");
  }

  private revDir(courseId: string, revisionId: string): string {
    return join(this.contractDir(courseId), revisionId);
  }

  // ---- Draft（course 作用域工作草稿）----

  async readDraft(courseId: string): Promise<ContractDraftRecord | null> {
    const raw = await readJson<unknown>(join(this.contractDir(courseId), "draft.json"));
    if (raw === null) return null;
    const parsed = contractDraftRecordSchema.safeParse(raw);
    if (!parsed.success || parsed.data.courseId !== courseId) return null; // fail-closed：损坏/错课程 → null
    return parsed.data;
  }

  async writeDraft(courseId: string, record: ContractDraftRecord): Promise<void> {
    if (record.courseId !== courseId) {
      throw new Error(`contract draft courseId mismatch: store=${courseId} record=${record.courseId}`);
    }
    // 写入前过 schema（含 interactionPolicy/masteryPolicy 必填）：坏数据不落盘
    const parsed = contractDraftRecordSchema.safeParse(record);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(`contract draft invalid: ${issue?.path.join(".")} ${issue?.message ?? ""}`);
    }
    await mkdir(this.contractDir(courseId), { recursive: true });
    await atomicWriteJson(join(this.contractDir(courseId), "draft.json"), record);
  }

  async deleteDraft(courseId: string): Promise<void> {
    await rm(join(this.contractDir(courseId), "draft.json"), { force: true }); // 幂等
  }

  // ---- approve 凭据（同 key 重放与崩溃恢复判定；原子单文件，随批准覆盖）----

  async writeApproveStamp(
    courseId: string,
    stamp: { key: string; requestHash: string; contractRevisionId: string; revisionNumber: number }
  ): Promise<void> {
    const parsed = contractApproveStampSchema.safeParse(stamp);
    if (!parsed.success) throw new Error(`contract approve stamp invalid: ${parsed.error.issues[0]?.message ?? ""}`);
    await mkdir(this.contractDir(courseId), { recursive: true });
    await atomicWriteJson(join(this.contractDir(courseId), "approve.json"), stamp);
  }

  async readApproveStamp(courseId: string): Promise<{ key: string; requestHash: string; contractRevisionId: string; revisionNumber: number } | null> {
    const raw = await readJson<unknown>(join(this.contractDir(courseId), "approve.json"));
    if (raw === null) return null;
    const parsed = contractApproveStampSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  // ---- 不可变 revision 包 ----

  private async listRevisions(courseId: string): Promise<string[]> {
    try {
      const entries = await readdir(this.contractDir(courseId));
      return entries.filter((name) => REV_DIR_RE.test(name)).sort((a, b) => Number(a.replace("rev-", "")) - Number(b.replace("rev-", "")));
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
    return (await this.readManifest(courseId, revisionId)) !== null;
  }

  async readManifest(courseId: string, revisionId: string): Promise<ContractRevisionManifest | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    const raw = await readJson<unknown>(join(this.revDir(courseId, revisionId), "manifest.json"));
    if (raw === null) return null;
    const parsed = contractRevisionManifestSchema.safeParse(raw);
    return parsed.success && parsed.data.courseId === courseId ? parsed.data : null;
  }

  /**
   * 原子写 rev-N 批准包（镜像 SyllabusStore.writeRevisionPackage 的三段式）：
   * `.approving-<contractRevisionId>/` 写完整 content + manifest → 读回实际字节
   * 校验身份与 sha256 → 原子 rename 为 rev-N。rev-N 已存在则抛错（不可变）。
   * **不写 current 指针**——指针由 writeCurrentPointer 在包可见后单独推进。
   */
  async writeRevisionPackage(
    courseId: string,
    revisionId: string,
    content: ContractRevisionContent,
    contractRevisionId: string
  ): Promise<ContractRevisionManifest> {
    if (!REV_DIR_RE.test(revisionId)) throw new Error(`invalid revision id: ${revisionId}`);
    const parsedContent = contractRevisionContentSchema.safeParse(content);
    if (!parsedContent.success) {
      const issue = parsedContent.error.issues[0];
      throw new Error(`contract revision content invalid: ${issue?.path.join(".")} ${issue?.message ?? ""}`);
    }
    await mkdir(this.contractDir(courseId), { recursive: true });
    if (await this.revisionExists(courseId, revisionId)) {
      throw new Error(`revision already exists: ${revisionId}`);
    }

    const tempDir = join(this.contractDir(courseId), `${TEMP_DIR_PREFIX}${contractRevisionId}`);
    await rm(tempDir, { recursive: true, force: true }); // 同 id 重试的崩溃残留
    await mkdir(tempDir, { recursive: false });

    const contentBytes = Buffer.from(JSON.stringify(content, null, 2), "utf8");
    const manifest: ContractRevisionManifest = {
      schemaVersion: 1,
      contractRevisionId,
      courseId,
      revisionNumber: Number(revisionId.replace("rev-", "")),
      approvedAt: new Date().toISOString(),
      contentSha256: sha256Hex(contentBytes)
    };
    await writeFile(join(tempDir, "content.json"), contentBytes);
    await writeFile(join(tempDir, "manifest.json"), Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));

    const reread = await this.readPackage(tempDir);
    if (
      reread === null ||
      reread.manifest.contractRevisionId !== contractRevisionId ||
      reread.manifest.revisionNumber !== Number(revisionId.replace("rev-", "")) ||
      reread.manifest.courseId !== courseId
    ) {
      throw new Error(`contract revision package verification failed: ${revisionId}`);
    }

    await renameWithRetry(tempDir, join(this.contractDir(courseId), revisionId)); // 原子可见；已存在 → 不可变失败
    return manifest;
  }

  /** current 指针原子推进（只在 rev-N 包完整可见之后调用）。 */
  async writeCurrentPointer(courseId: string, manifest: ContractRevisionManifest): Promise<void> {
    if (manifest.courseId !== courseId) throw new Error(`current pointer courseId mismatch: ${manifest.courseId}`);
    await atomicWriteJson(join(this.contractDir(courseId), "current.json"), {
      contractRevisionId: manifest.contractRevisionId,
      revisionNumber: manifest.revisionNumber
    } satisfies ContractCurrentPointer);
  }

  /** 读 rev-N 包；身份/courseId/sha 任一不符 → null（fail-closed）。 */
  async readRevision(courseId: string, revisionId: string): Promise<ApprovedContract | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    return this.readPackage(this.revDir(courseId, revisionId), courseId);
  }

  /** Resolve an activated syllabus' frozen opaque identity without consulting current.json. */
  async readByContractRevisionId(courseId: string, contractRevisionId: string): Promise<ApprovedContract | null> {
    if (!COURSE_ID_RE.test(courseId) || !CONTRACT_REVISION_ID_RE.test(contractRevisionId)) return null;
    let entries;
    try {
      entries = await readdir(this.contractDir(courseId), { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    let found: ApprovedContract | null = null;
    for (const entry of entries) {
      if (!entry.isDirectory() || !REV_DIR_RE.test(entry.name)) continue;
      const revision = await this.readRevision(courseId, entry.name);
      if (!revision || revision.manifest.contractRevisionId !== contractRevisionId) continue;
      if (revision.manifest.revisionNumber !== Number(entry.name.slice(4)) || found !== null) return null;
      found = revision;
    }
    return found;
  }

  /**
   * 经 current 指针读取当前已批准 Contract：指针缺失/损坏/悬挂、目标包校验失败
   * 一律返回 null——指针绝不指向不存在或不一致的包这一不变量在读路径强制执行。
   */
  async readCurrentRevision(courseId: string): Promise<ApprovedContract | null> {
    const rawPointer = await readJson<unknown>(join(this.contractDir(courseId), "current.json"));
    if (rawPointer === null) return null;
    const pointer = contractCurrentPointerSchema.safeParse(rawPointer);
    if (!pointer.success) return null;
    const revision = await this.readRevision(courseId, `rev-${pointer.data.revisionNumber}`);
    if (revision === null) return null; // 悬挂指针：包不存在或校验失败
    if (revision.manifest.contractRevisionId !== pointer.data.contractRevisionId) return null; // 指针与包身份不一致
    return revision;
  }

  private async readPackage(dir: string, expectedCourseId?: string): Promise<ApprovedContract | null> {
    const rawManifest = await readJson<unknown>(join(dir, "manifest.json"));
    if (rawManifest === null) return null;
    const manifest = contractRevisionManifestSchema.safeParse(rawManifest);
    if (!manifest.success) return null;
    if (expectedCourseId !== undefined && manifest.data.courseId !== expectedCourseId) return null;

    const rawContent = await readJson<unknown>(join(dir, "content.json"));
    if (rawContent === null) return null;
    const content = contractRevisionContentSchema.safeParse(rawContent);
    if (!content.success) return null;

    // 完整性：content.json 实际字节的 sha256 必须与 manifest 声明一致（防篡改/半包）
    let contentBytes: Buffer;
    try {
      contentBytes = await readFile(join(dir, "content.json"));
    } catch {
      return null;
    }
    if (sha256Hex(contentBytes) !== manifest.data.contentSha256) return null;

    return { manifest: manifest.data, content: content.data };
  }
}
