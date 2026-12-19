import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { atomicWriteJson, readJson } from "../authoring/fs-utils.js";
import { type ContentSource } from "../../shared/adaptive-contracts.js";
import { COURSE_ID_RE, SNAPSHOT_ID_RE } from "../../shared/version-contracts.js";
import type { RebuildMarker, ReviewItem, ReviewSessionRecord } from "./review-schema.js";
import { REVIEW_ITEM_ID_RE, REVIEW_SESSION_ID_RE, normalizeReviewSource, reviewSourceKey, reviewItemSchema, reviewSessionSchema, rebuildMarkerSchema } from "./review-schema.js";

const ITEM_FILE_RE = /^review-itm-[0-9a-f]{16}\.json$/;
const SESSION_FILE_RE = /^review-ses-[0-9a-f]{16}\.json$/;
const MARKER_FILE_RE = /^(?:snap-[0-9a-f]{16}|run-[0-9a-f]{16})\.json$/;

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
    const raw = await readJson<unknown>(join(this.reviewRoot, courseId, "items", `${itemId}.json`));
    return raw === null ? null : this.normalizeItem(raw);
  }

  /** 课程全部复习项（按文件名稳定排序）。 */
  async listItems(courseId: string): Promise<ReviewItem[]> {
    return (await this.listDir<unknown>(join(this.reviewRoot, courseId, "items"), ITEM_FILE_RE)).map(record => this.normalizeItem(record));
  }

  /** 自然键 (courseId, sourceSnapshotId, questionId) 查重（实时创建与恢复补齐共用）。 */
  async findItemByNaturalKey(courseId: string, sourceSnapshotId: string | ContentSource, questionId: string): Promise<ReviewItem | null> {
    const items = await this.listItems(courseId);
    const source = typeof sourceSnapshotId === "string" ? { kind: "version-snapshot" as const, snapshotId: sourceSnapshotId } : sourceSnapshotId;
    return items.find(item => reviewSourceKey(normalizeReviewSource(item)) === reviewSourceKey(source) && item.questionId === questionId) ?? null;
  }

  // ---- sessions ----

  async saveSession(record: ReviewSessionRecord): Promise<void> {
    const dir = join(this.reviewRoot, record.courseId, "sessions");
    await mkdir(dir, { recursive: true });
    await atomicWriteJson(join(dir, `${record.reviewSessionId}.json`), record);
  }

  async readSession(courseId: string, reviewSessionId: string): Promise<ReviewSessionRecord | null> {
    if (!COURSE_ID_RE.test(courseId) || !REVIEW_SESSION_ID_RE.test(reviewSessionId)) return null;
    const raw = await readJson<unknown>(join(this.reviewRoot, courseId, "sessions", `${reviewSessionId}.json`));
    return raw === null ? null : this.normalizeSession(raw);
  }

  /** 同 (courseId, key) 的既有会话（创建幂等：同键重放返回原会话）。 */
  async findSessionByKey(courseId: string, key: string): Promise<ReviewSessionRecord | null> {
    const sessions = await this.listSessions(courseId);
    return sessions.find((record) => record.key === key) ?? null;
  }

  async listSessions(courseId: string): Promise<ReviewSessionRecord[]> {
    return (await this.listDir<unknown>(join(this.reviewRoot, courseId, "sessions"), SESSION_FILE_RE)).map(record => this.normalizeSession(record));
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
    await atomicWriteJson(join(dir, `${marker.kind === "activity-run" ? marker.runId : marker.snapshotId}.json`), marker);
  }

  async readMarker(courseId: string, snapshotId: string): Promise<RebuildMarker | null> {
    if (!COURSE_ID_RE.test(courseId) || !(SNAPSHOT_ID_RE.test(snapshotId) || /^run-[0-9a-f]{16}$/.test(snapshotId))) return null;
    return readJson<RebuildMarker>(join(this.reviewRoot, "rebuild", courseId, `${snapshotId}.json`));
  }

  /** 删除标记（仅允许发生在全部项持久化成功之后，spec §4 步骤 5）；不存在时幂等 no-op。 */
  async deleteMarker(courseId: string, snapshotId: string): Promise<void> {
    if (!COURSE_ID_RE.test(courseId) || !(SNAPSHOT_ID_RE.test(snapshotId) || /^run-[0-9a-f]{16}$/.test(snapshotId))) return;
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
        const parsed = rebuildMarkerSchema.safeParse(marker);
        if (parsed.success && parsed.data.courseId === entry.name) {
          const expected = parsed.data.kind === "activity-run" ? parsed.data.runId : parsed.data.snapshotId;
          if (file.name === expected + ".json") markers.push(parsed.data);
        }
      }
    }
    return markers;
  }

  private normalizeItem(raw: unknown): ReviewItem {
    const item = reviewItemSchema.parse(raw);
    return { ...item, source: normalizeReviewSource(item) };
  }

  private normalizeSession(raw: unknown): ReviewSessionRecord {
    const session = reviewSessionSchema.parse(raw);
    return { ...session, items: session.items.map(item => ({ ...item, source: normalizeReviewSource(item) })) };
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
