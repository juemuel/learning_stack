import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { Dirent } from "node:fs";
import { join } from "node:path";
import {
  SNAPSHOT_ID_RE,
  validateSnapshotConsistency,
  versionSnapshotContentSchema,
  versionSnapshotManifestSchema,
  questionSetSchema,
  type GenerationAttemptIdentity,
  type QuestionSet,
  type VersionSnapshotContent,
  type VersionSnapshotManifest,
  type VersionSnapshotValidation
} from "../../shared/version-contracts.js";
import { CONTRACT_REVISION_ID_RE, SYLLABUS_REVISION_ID_RE } from "../../shared/version-contracts.js";
import { atomicWriteJson, readJson, sha256Hex, renameWithRetry} from "../authoring/fs-utils.js";
import { newSnapshotId } from "./ids.js";

const TEMP_DIR_PREFIX = ".generating-";
const SNAP_DIR_RE = SNAPSHOT_ID_RE;

export interface WriteSnapshotInput {
  courseId: string;
  syllabusRevisionId: string;
  blueprintId: string;
  content: VersionSnapshotContent;
  questions: QuestionSet;
  /** 最终成功 attempt 的身份（manifest 绑定它，spec §9.2）。 */
  attempt: GenerationAttemptIdentity;
  generatorStrategy: string;
  validation: VersionSnapshotValidation;
  summaryForNextVersion: string;
  /** 临时目录后缀（用 attempt eventId；同事件重试先清残留）。 */
  tempKey: string;
  /** 生成该快照的已批准 Contract（Task 5 必填：未确认 Contract 不产生正式快照，spec §11.5）。 */
  contractRevisionId: string;
  /** 快照生成时的课程语言风格（design 2026-09-22 §13.6）：AI 判定反馈语气来源；可选（旧快照无字段兼容）。 */
  languageStyle?: string;
}

/**
 * S-B Version 快照存储（spec §14.2 `.learning-studio/versions/<courseId>/<syllabusRevisionId>/
 * <blueprintId>/snap-<id>/`）：manifest.json + content.json + questions.json 三文件自包含包，
 * `.generating-<tempKey>/` 临时目录 → 读回校验（身份 + 实际字节 sha + 结构自洽）→ 原子 rename。
 * 与 syllabus 的 `.activating-` 模式同构（spec §9.2「复用不可变快照模式」）：快照不可变、
 * 已存在即抛错、绝不留无 manifest 的半包对外可见。
 */
export class VersionStore {
  constructor(
    readonly versionsRoot: string,
    readonly quarantineRoot: string
  ) {}

  private blueprintDir(courseId: string, syllabusRevisionId: string, blueprintId: string): string {
    return join(this.versionsRoot, courseId, syllabusRevisionId, blueprintId);
  }

  /**
   * 业务身份（courseId + syllabusRevisionId + blueprintId）下是否存在**已提交**快照
   * （生成触发的前置判定；fail-closed 同 hasAnySnapshot：manifest 存在但不可解析 → true）。
   */
  async hasSnapshotAt(courseId: string, syllabusRevisionId: string, blueprintId: string): Promise<boolean> {
    const dir = this.blueprintDir(courseId, syllabusRevisionId, blueprintId);
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !SNAP_DIR_RE.test(entry.name)) continue;
      let raw: string;
      try {
        raw = await readFile(join(dir, entry.name, "manifest.json"), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; // 无 manifest 的目录不算已提交
        throw error;
      }
      try {
        const manifest = JSON.parse(raw) as { metadata?: { snapshotId?: unknown } };
        if (typeof manifest.metadata?.snapshotId === "string" && manifest.metadata.snapshotId !== "") return true;
      } catch {
        return true; // 存在但不可解析 → 无法排除是已提交快照 → 按已留存处理（fail-closed）
      }
    }
    return false;
  }

  async listSnapshots(courseId: string, syllabusRevisionId: string, blueprintId: string): Promise<string[]> {
    try {
      const entries = await readdir(this.blueprintDir(courseId, syllabusRevisionId, blueprintId), { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && SNAP_DIR_RE.test(entry.name))
        .map((entry) => entry.name)
        .sort();
    } catch {
      return [];
    }
  }

  /**
   * 按 snapshotId 反查其 (syllabusRevisionId, blueprintId)（S-D 复习轨读取来源题目用；
   * ReviewItem 不携带大纲修订号，只能扫描课程目录定位——修订×蓝图数量在 MVP 规模下很小）。
   */
  async locateSnapshot(courseId: string, snapshotId: string): Promise<{ syllabusRevisionId: string; blueprintId: string } | null> {
    if (!SNAPSHOT_ID_RE.test(snapshotId)) return null;
    const courseRoot = join(this.versionsRoot, courseId);
    let revisionDirs;
    try {
      revisionDirs = await readdir(courseRoot, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const revision of revisionDirs) {
      if (!revision.isDirectory() || !SYLLABUS_REVISION_ID_RE.test(revision.name)) continue;
      let blueprintDirs;
      try {
        blueprintDirs = await readdir(join(courseRoot, revision.name), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const blueprint of blueprintDirs) {
        if (!blueprint.isDirectory()) continue;
        try {
          await readFile(join(courseRoot, revision.name, blueprint.name, snapshotId, "manifest.json"), "utf8");
          return { syllabusRevisionId: revision.name, blueprintId: blueprint.name };
        } catch {
          continue;
        }
      }
    }
    return null;
  }

  /** 读并校验单个快照包（三文件全可读且 schema 通过才返回；任何缺失/损坏 → null，fail-closed）。 */
  async readSnapshot(
    courseId: string,
    syllabusRevisionId: string,
    blueprintId: string,
    snapshotId: string
  ): Promise<{ manifest: VersionSnapshotManifest; content: VersionSnapshotContent; questions: QuestionSet } | null> {
    if (!SNAP_DIR_RE.test(snapshotId)) return null;
    const dir = join(this.blueprintDir(courseId, syllabusRevisionId, blueprintId), snapshotId);
    const rawManifest = await readJson<VersionSnapshotManifest>(join(dir, "manifest.json"));
    if (rawManifest === null) return null;
    const manifest = versionSnapshotManifestSchema.safeParse(rawManifest);
    if (!manifest.success) return null;
    const rawContent = await readJson<VersionSnapshotContent>(join(dir, "content.json"));
    if (rawContent === null) return null;
    const content = versionSnapshotContentSchema.safeParse(rawContent);
    if (!content.success) return null;
    const rawQuestions = await readJson<QuestionSet>(join(dir, "questions.json"));
    if (rawQuestions === null) return null;
    const questions = questionSetSchema.safeParse(rawQuestions);
    if (!questions.success) return null;
    return { manifest: manifest.data, content: content.data, questions: questions.data };
  }

  /** 指定文件（content/questions）实际字节的 sha256（对账/完整性用；读取失败 → null）。 */
  async fileSha256(
    courseId: string,
    syllabusRevisionId: string,
    blueprintId: string,
    snapshotId: string,
    file: "content" | "questions"
  ): Promise<string | null> {
    if (!SNAP_DIR_RE.test(snapshotId)) return null;
    try {
      return sha256Hex(await readFile(join(this.blueprintDir(courseId, syllabusRevisionId, blueprintId), snapshotId, `${file}.json`)));
    } catch {
      return null;
    }
  }

  /**
   * 原子写快照包：生成 snapshotId → `.generating-<tempKey>/` 写三文件（sha 对实际写入字节）→
   * 读回校验（manifest 身份一致、sha 匹配实际字节、结构自洽）→ 原子 rename。
   * 同身份已有任何 snap 目录 → 抛错（不可变、永不覆盖，spec §9.3）。
   */
  async writeSnapshotPackage(input: WriteSnapshotInput): Promise<VersionSnapshotManifest> {
    const { courseId, syllabusRevisionId, blueprintId } = input;
    if (!CONTRACT_REVISION_ID_RE.test(input.contractRevisionId)) {
      throw new Error(`snapshot write requires valid contractRevisionId: ${input.contractRevisionId}`);
    }
    const targetDir = this.blueprintDir(courseId, syllabusRevisionId, blueprintId);
    await mkdir(targetDir, { recursive: true });
    const existing = await this.listSnapshots(courseId, syllabusRevisionId, blueprintId);
    if (existing.length > 0) {
      throw new Error(`snapshot already exists for ${courseId}/${syllabusRevisionId}/${blueprintId}: ${existing.join(",")}`);
    }

    const tempDir = join(targetDir, `${TEMP_DIR_PREFIX}${input.tempKey}`);
    await rm(tempDir, { recursive: true, force: true }); // 同一事件重试的残留
    await mkdir(tempDir, { recursive: false });

    const contentBytes = Buffer.from(JSON.stringify(input.content, null, 2), "utf8");
    const questionsBytes = Buffer.from(JSON.stringify(input.questions, null, 2), "utf8");
    const manifest: VersionSnapshotManifest = {
      schemaVersion: 1,
      metadata: {
        snapshotId: newSnapshotId(),
        courseId,
        syllabusRevisionId,
        versionBlueprintId: blueprintId,
        generatorStrategy: input.generatorStrategy,
        generatedAt: new Date().toISOString(),
        validation: input.validation,
        summaryForNextVersion: input.summaryForNextVersion,
        contractRevisionId: input.contractRevisionId,
        ...(input.languageStyle === undefined ? {} : { languageStyle: input.languageStyle })
      },
      attempt: input.attempt,
      contentSha256: sha256Hex(contentBytes),
      questionsSha256: sha256Hex(questionsBytes)
    };
    await writeFile(join(tempDir, "content.json"), contentBytes);
    await writeFile(join(tempDir, "questions.json"), questionsBytes);
    await atomicWriteJson(join(tempDir, "manifest.json"), manifest);

    // 读回校验：包完整、身份与 sha（对实际字节）与结构自洽全部一致才 rename
    const rereadManifest = versionSnapshotManifestSchema.safeParse(
      JSON.parse(await readFile(join(tempDir, "manifest.json"), "utf8"))
    );
    const rereadContent = await readJson<VersionSnapshotContent>(join(tempDir, "content.json"));
    const rereadQuestions = await readJson<QuestionSet>(join(tempDir, "questions.json"));
    const actualContentSha = await this.fileSha256Of(join(tempDir, "content.json"));
    const actualQuestionsSha = await this.fileSha256Of(join(tempDir, "questions.json"));
    const consistency =
      rereadManifest.success && rereadContent !== null && rereadQuestions !== null
        ? validateSnapshotConsistency({ content: versionSnapshotContentSchema.parse(rereadContent), questions: questionSetSchema.parse(rereadQuestions) })
        : ["unreadable"];
    if (
      !rereadManifest.success ||
      rereadContent === null ||
      rereadQuestions === null ||
      actualContentSha === null ||
      actualQuestionsSha === null ||
      actualContentSha !== rereadManifest.data.contentSha256 ||
      actualQuestionsSha !== rereadManifest.data.questionsSha256 ||
      rereadManifest.data.attempt.eventId !== input.attempt.eventId ||
      rereadManifest.data.metadata.courseId !== courseId ||
      rereadManifest.data.metadata.syllabusRevisionId !== syllabusRevisionId ||
      rereadManifest.data.metadata.versionBlueprintId !== blueprintId ||
      rereadManifest.data.metadata.contractRevisionId !== input.contractRevisionId ||
      rereadManifest.data.metadata.languageStyle !== input.languageStyle ||
      consistency.length > 0
    ) {
      throw new Error(`snapshot package verification failed: ${courseId}/${syllabusRevisionId}/${blueprintId}`);
    }

    await renameWithRetry(tempDir, join(targetDir, rereadManifest.data.metadata.snapshotId)); // 原子可见
    return rereadManifest.data;
  }

  /**
   * 损坏/不可裁决的快照包隔离（spec §9.5 recovery-required 落点）：整目录移入 quarantine/
   * （保留原相对路径结构），交运维依事件日志人工裁决；绝不原地删除。
   */
  async quarantineSnapshot(courseId: string, syllabusRevisionId: string, blueprintId: string, snapshotId: string): Promise<boolean> {
    if (!SNAP_DIR_RE.test(snapshotId)) return false;
    const source = join(this.blueprintDir(courseId, syllabusRevisionId, blueprintId), snapshotId);
    const target = join(this.quarantineRoot, courseId, syllabusRevisionId, blueprintId, snapshotId);
    try {
      await mkdir(join(this.quarantineRoot, courseId, syllabusRevisionId, blueprintId), { recursive: true });
      await rename(source, target);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }

  /** 清理残留的 .generating-* 临时目录（崩溃残留；启动恢复第 3 步），返回清理数量。 */
  async cleanupTempDirs(courseId: string): Promise<number> {
    let removed = 0;
    const courseRoot = join(this.versionsRoot, courseId);
    const walk = async (dir: string): Promise<void> => {
      let entries: Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const child = join(dir, entry.name);
        if (entry.name.startsWith(TEMP_DIR_PREFIX)) {
          await rm(child, { recursive: true, force: true });
          removed += 1;
        } else {
          await walk(child);
        }
      }
    };
    await walk(courseRoot);
    return removed;
  }

  private async fileSha256Of(filePath: string): Promise<string | null> {
    try {
      return sha256Hex(await readFile(filePath));
    } catch {
      return null;
    }
  }
}

