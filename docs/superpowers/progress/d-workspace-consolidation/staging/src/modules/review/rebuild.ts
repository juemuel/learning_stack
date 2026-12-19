import type { LearningStore } from "../learning/learning-store.js";
import { ReviewSourceResolver } from "./source-resolver.js";
import { deriveAdaptiveReviewItems, deriveAndPersistReviewItems, type ReviewItemCreationDeps } from "./item-creation.js";
import type { RebuildMarker } from "./review-schema.js";

/**
 * 启动恢复（spec §4.1 rebuild 补齐）：对每个 rebuild 标记，定位该快照的**已结束**
 * LearningSession，按与实时创建相同的映射重算期望项集合并幂等补齐；集合完整后删除标记。
 *
 * 锁纪律：本模块禁止任何锁调用（静态断言覆盖）。逐课程串行化由外层装配注入
 * `runExclusive`（app.ts 以课程锁实现——恢复中用户又完成版本时在同一把锁上排队）。
 * fail-closed：找不到已结束会话或快照不可读 → 保留标记 + 告警，交人工裁决，
 * 不自动销毁证据（与 generation recovery-required 同款语义）。
 */

export interface ReviewRecoveryDeps extends ReviewItemCreationDeps {
  learning: LearningStore;
  warn: (message: string) => void;
}

export async function recoverReviewMarkers(
  deps: ReviewRecoveryDeps,
  runExclusive: (courseId: string, action: () => Promise<void>) => Promise<void>
): Promise<void> {
  const markers = await deps.review.listMarkers();
  if (markers.length === 0) return;
  const byCourse = new Map<string, RebuildMarker[]>();
  for (const marker of markers) {
    const list = byCourse.get(marker.courseId) ?? [];
    list.push(marker);
    byCourse.set(marker.courseId, list);
  }
  for (const [courseId, courseMarkers] of byCourse) {
    await runExclusive(courseId, async () => {
      for (const marker of courseMarkers) {
        await recoverOneMarker(deps, marker);
      }
    });
  }
}

async function recoverOneMarker(deps: ReviewRecoveryDeps, marker: RebuildMarker): Promise<void> {
  if (marker.kind === "activity-run") {
    try {
      if (!deps.adaptive) throw new Error("adaptive store unavailable");
      const archive = await deps.adaptive.readArchive(marker.runId, marker.archiveId);
      if (!archive || archive.courseId !== marker.courseId || archive.syllabusRevisionId !== marker.syllabusRevisionId || archive.blueprintId !== marker.blueprintId) throw new Error("completed archive unavailable");
      await deriveAdaptiveReviewItems({ review: deps.review, adaptive: deps.adaptive,
        resolver: deps.resolver ?? new ReviewSourceResolver({ versions: deps.versions, adaptive: deps.adaptive }), now: deps.now }, archive);
      await deps.review.deleteMarker(marker.courseId, marker.runId);
    } catch (error) {
      deps.warn(`[review] rebuild marker kept (fail-closed): ${marker.courseId}/${marker.runId} — ${error instanceof Error ? error.message : String(error)}`);
    }
    return;
  }
  const where = `${marker.courseId}/${marker.snapshotId}`;
  const session = await deps.learning.findEndedSessionBySnapshot(marker.courseId, marker.snapshotId);
  if (session === null) {
    deps.warn(`[review] rebuild marker kept (fail-closed): no ended learning session for ${where}`);
    return;
  }
  try {
    const { created, skipped } = await deriveAndPersistReviewItems(deps, marker, session.attempts);
    await deps.review.deleteMarker(marker.courseId, marker.snapshotId);
    if (created > 0) deps.warn(`[review] recovery completed ${created} missing item(s) for ${where} (${skipped} already present)`);
  } catch (error) {
    deps.warn(
      `[review] rebuild marker kept (fail-closed): ${where} — ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
