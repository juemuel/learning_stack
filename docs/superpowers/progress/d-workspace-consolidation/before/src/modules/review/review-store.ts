import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { atomicWriteJson, readJson } from "../authoring/fs-utils.js";
import { COURSE_ID_RE, SNAPSHOT_ID_RE } from "../../shared/version-contracts.js";
import type { RebuildMarker, ReviewItem, ReviewSessionRecord } from "./review-schema.js";
import { REVIEW_ITEM_ID_RE, REVIEW_SESSION_ID_RE } from "./review-schema.js";

const ITEM_FILE_RE = /^review-itm-[0-9a-f]{16}\.json$/;
const SESSION_FILE_RE = /^review-ses-[0-9a-f]{16}\.json$/;
const MARKER_FILE_RE = /^snap-[0-9a-f]{16}\.json$/;

/**
 * 复习轨文件存储（spec §3.3，对齐 LearningStore 模式：mkdir + atomicWriteJson）：
 * `.learning-studio/review/<courseId>/items/<itemId>.json`（每复习项一个文件）、
 * `…/<courseId>/sessions/<reviewSessionId>.json`、`…/rebuild/<courseId>/<snapshotId>.json`
 * （补齐标记：意图先行，恢复成功后删除）。课程级队列 = 扫描 items/ 全量（MVP 无索引文件）。
 * 「同自然键至多一个 ReviewItem」由调用方在课程级锁内 findItemByNaturalKey + saveItem 保证。
 */
export class ReviewStore {
  constructor(readonly reviewRoot: string) {}

  // ---- items ----

  async saveItem(item: ReviewItem): Promise<void> {
    const dir = join(this.reviewRoot, item.courseId, "items");
    await mkdir(dir, { recursive: true });
    await atomicWriteJson(join(dir, `${item.itemId}.json`), item);
  }

  async readItem(courseId: string, itemId: string): Promise<ReviewItem | null> {
    if (!COURSE_ID_RE.test(courseId) || !REVIEW_ITEM_ID_RE.test(itemId)) return null;
    return readJson<ReviewItem>(join(this.reviewRoot, courseId, "items", `${itemId}.json`));
  }

  /** 课程全部复习项（按文件名稳定排序）。 */
  async listItems(courseId: string): Promise<ReviewItem[]> {
    return this.listDir<ReviewItem>(join(this.reviewRoot, courseId, "items"), ITEM_FILE_RE);
  }

  /** 自然键 (courseId, sourceSnapshotId, questionId) 查重（实时创建与恢复补齐共用）。 */
  async findItemByNaturalKey(courseId: string, sourceSnapshotId: string, questionId: string): Promise<ReviewItem | null> {
    const items = await this.listItems(courseId);
    return items.find((item) => item.sourceSnapshotId === sourceSnapshotId && item.questionId === questionId) ?? null;
  }

  // ---- sessions ----

  async saveSession(record: ReviewSessionRecord): Promise<void> {
    const dir = join(this.reviewRoot, record.courseId, "sessions");
    await mkdir(dir, { recursive: true });
    await atomicWriteJson(join(dir, `${record.reviewSessionId}.json`), record);
  }

  async readSession(courseId: string, reviewSessionId: string): Promise<ReviewSessionRecord | null> {
    if (!COURSE_ID_RE.test(courseId) || !REVIEW_SESSION_ID_RE.test(reviewSessionId)) return null;
    return readJson<ReviewSessionRecord>(join(this.reviewRoot, courseId, "sessions", `${reviewSessionId}.json`));
  }

  /** 同 (courseId, key) 的既有会话（创建幂等：同键重放返回原会话）。 */
  async findSessionByKey(courseId: string, key: string): Promise<ReviewSessionRecord | null> {
    const sessions = await this.listSessions(courseId);
    return sessions.find((record) => record.key === key) ?? null;
  }

  async listSessions(courseId: string): Promise<ReviewSessionRecord[]> {
    return this.listDir<ReviewSessionRecord>(join(this.reviewRoot, courseId, "sessions"), SESSION_FILE_RE);
  }

  /** 按 reviewSessionId 反查会话（GET 路由不带 courseId；扫描课程目录，排除 rebuild 标记目录）。 */
  async findSessionById(reviewSessionId: string): Promise<ReviewSessionRecord | null> {
    if (!REVIEW_SESSION_ID_RE.test(reviewSessionId)) return null;
    let courseDirs;
    try {
      courseDirs = await readdir(this.reviewRoot, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of courseDirs) {
      if (!entry.isDirectory() || entry.name === "rebuild" || !COURSE_ID_RE.test(entry.name)) continue;
      const record = await this.readSession(entry.name, reviewSessionId);
      if (record !== null) return record;
    }
    return null;
  }

  // ---- rebuild 标记 ----

  async writeMarker(marker: RebuildMarker): Promise<void> {
    const dir = join(this.reviewRoot, "rebuild", marker.courseId);
    await mkdir(dir, { recursive: true });
    await atomicWriteJson(join(dir, `${marker.snapshotId}.json`), marker);
  }

  async readMarker(courseId: string, snapshotId: string): Promise<RebuildMarker | null> {
    if (!COURSE_ID_RE.test(courseId) || !SNAPSHOT_ID_RE.test(snapshotId)) return null;
    return readJson<RebuildMarker>(join(this.reviewRoot, "rebuild", courseId, `${snapshotId}.json`));
  }

  /** 删除标记（仅允许发生在全部项持久化成功之后，spec §4 步骤 5）；不存在时幂等 no-op。 */
  async deleteMarker(courseId: string, snapshotId: string): Promise<void> {
    if (!COURSE_ID_RE.test(courseId) || !SNAPSHOT_ID_RE.test(snapshotId)) return;
    await rm(join(this.reviewRoot, "rebuild", courseId, `${snapshotId}.json`), { force: true });
  }

  /** 全部待补齐标记（跨课程；启动恢复入口）。损坏文件 fail-closed 跳过。 */
  async listMarkers(): Promise<RebuildMarker[]> {
    const markers: RebuildMarker[] = [];
    let courseDirs;
    try {
      courseDirs = await readdir(join(this.reviewRoot, "rebuild"), { withFileTypes: true });
    } catch {
      return [];
    }
    for (const entry of courseDirs) {
      if (!entry.isDirectory() || !COURSE_ID_RE.test(entry.name)) continue;
      const dir = join(this.reviewRoot, "rebuild", entry.name);
      let files;
      try {
        files = await readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const file of files) {
        if (!file.isFile() || !MARKER_FILE_RE.test(file.name)) continue;
        const marker = await readJson<RebuildMarker>(join(dir, file.name));
        if (marker !== null) markers.push(marker);
      }
    }
    return markers;
  }

  // ---- 私有 helper ----

  private async listDir<T>(dir: string, fileRe: RegExp): Promise<T[]> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const records: T[] = [];
    for (const entry of entries.filter((item) => item.isFile() && fileRe.test(item.name)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const record = await readJson<T>(join(dir, entry.name));
      if (record !== null) records.push(record);
    }
    return records;
  }
}
