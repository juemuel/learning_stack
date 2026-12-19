import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  CourseProgressRecord,
  LearningSessionRecord
} from "../../shared/learning-contracts.js";
import { atomicWriteJson, readJson } from "../authoring/fs-utils.js";

const SESSION_FILE_RE = /^sess-[0-9a-f]{16}\.json$/;

/**
 * 学习记录存储（spec §8/§14.2/裁定 1）：MVP 单学习者、文件持久化——
 * `.learning-studio/learning/sessions/<sessionId>.json`（每会话一个文件，原子写）与
 * `.learning-studio/learning/progress/<courseId>.json`（主线完成记录）。
 * 「同一（学习者, snapshot, mainline) 至多一个未结束会话」的不变式由
 * findOpenSession（服务层在课程级锁内调用）+ 会话创建幂等键共同保证；
 * SQLite 唯一约束按裁定 1 延后到多学习者/并发需求出现。
 */
export class LearningStore {
  constructor(readonly sessionsRoot: string, readonly progressRoot: string) {}

  /** 原子写会话（整体读改写在服务层课程级锁内进行）。 */
  async saveSession(record: LearningSessionRecord): Promise<void> {
    await mkdir(this.sessionsRoot, { recursive: true });
    await atomicWriteJson(this.sessionFile(record.sessionId), record);
  }

  async readSession(sessionId: string): Promise<LearningSessionRecord | null> {
    if (!SESSION_FILE_RE.test(`${sessionId}.json`)) return null;
    return readJson<LearningSessionRecord>(this.sessionFile(sessionId));
  }

  /** 同 (courseId, snapshotId) 的未结束会话（endedAt === null）；至多一个（不变式），取首个。 */
  async findOpenSession(courseId: string, snapshotId: string): Promise<LearningSessionRecord | null> {
    let entries;
    try {
      entries = await readdir(this.sessionsRoot, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !SESSION_FILE_RE.test(entry.name)) continue;
      const record = await readJson<LearningSessionRecord>(join(this.sessionsRoot, entry.name));
      if (record === null) continue;
      if (record.courseId === courseId && record.snapshotId === snapshotId && record.endedAt === null) {
        return record;
      }
    }
    return null;
  }

  /** 同 (courseId, snapshotId) 的已结束会话（复习 rebuild 补齐的数据源，spec §4.1），取 endedAt 最新。 */
  async findEndedSessionBySnapshot(courseId: string, snapshotId: string): Promise<LearningSessionRecord | null> {
    let best: LearningSessionRecord | null = null;
    let entries;
    try {
      entries = await readdir(this.sessionsRoot, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !SESSION_FILE_RE.test(entry.name)) continue;
      const record = await readJson<LearningSessionRecord>(join(this.sessionsRoot, entry.name));
      if (record === null) continue;
      if (record.courseId !== courseId || record.snapshotId !== snapshotId || record.endedAt === null) continue;
      if (best === null || best.endedAt === null || record.endedAt > best.endedAt) best = record;
    }
    return best;
  }

  /** Read every ended source for this exact current learner/version, including dangling snapshot references. */
  async listEndedSessionsForVersion(courseId: string, syllabusRevisionId: string, blueprintId: string, learnerId = "default"): Promise<LearningSessionRecord[]> {
    let entries;
    try { entries = await readdir(this.sessionsRoot, { withFileTypes: true }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    const sessions: LearningSessionRecord[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !SESSION_FILE_RE.test(entry.name)) continue;
      const record = await readJson<LearningSessionRecord>(join(this.sessionsRoot, entry.name));
      if (record && record.courseId === courseId && record.syllabusRevisionId === syllabusRevisionId
        && record.blueprintId === blueprintId && record.learnerId === learnerId && record.endedAt !== null) sessions.push(record);
    }
    return sessions;
  }
  async readProgress(courseId: string): Promise<CourseProgressRecord | null> {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(courseId)) return null;
    return readJson<CourseProgressRecord>(join(this.progressRoot, `${courseId}.json`));
  }

  async saveProgress(record: CourseProgressRecord): Promise<void> {
    await mkdir(this.progressRoot, { recursive: true });
    await atomicWriteJson(join(this.progressRoot, `${record.courseId}.json`), record);
  }

  private sessionFile(sessionId: string): string {
    return join(this.sessionsRoot, `${sessionId}.json`);
  }
}
