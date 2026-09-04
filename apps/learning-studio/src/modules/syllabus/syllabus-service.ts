import { createHash } from "node:crypto";
import type {
  ActivatedSyllabusDTO,
  AiCourseSummaryRow,
  GenerateOutlineResult,
  OutlineDraft,
  SyllabusCourseOverviewDTO,
  SyllabusCourseRecord,
  SyllabusDraft,
  SyllabusDraftDTO,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import { AIGatewayError } from "../ai/ai-gateway.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { EventLog } from "../authoring/event-log.js";
import { courseIdFromKey } from "./ids.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import type { SyllabusStore } from "./syllabus-store.js";

/** 局部 requestHash：与 authoring-service 的 3 行实现一致（架构决定：不跨模块导出再造共享依赖）。 */
function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** S-A 依赖：EventLog/CourseLock 由 app.ts 注入，与 AuthoringService 共享同一实例（架构决定 #5）。generator=null = 未配置 provider。 */
export interface SyllabusServiceDeps {
  store: SyllabusStore;
  generator: OutlineGenerator | null;
  events: EventLog;
  lock: CourseLock;
  /** reconcileActivate 隔离孤儿 rev-N 包的目标目录（Task S-6/S-7 使用）。 */
  quarantineRoot: string;
}

function toDraftDTO(draft: SyllabusDraft): SyllabusDraftDTO {
  return {
    title: draft.title,
    description: draft.description,
    teachingNorms: draft.teachingNorms,
    versionBlueprints: draft.versionBlueprints,
    draftRevision: draft.draftRevision,
    userBrief: draft.userBrief
  };
}

function toActivatedDTO(content: SyllabusRevisionContent, manifest: SyllabusManifest): ActivatedSyllabusDTO {
  return {
    syllabusRevisionId: manifest.syllabusRevisionId,
    revisionNumber: manifest.revisionNumber,
    activatedAt: manifest.activatedAt,
    baseSyllabusRevisionId: manifest.baseSyllabusRevisionId,
    content
  };
}

export class SyllabusService {
  constructor(readonly deps: SyllabusServiceDeps) {}

  private async requireCourse(courseId: string): Promise<SyllabusCourseRecord> {
    const record = await this.deps.store.readCourse(courseId);
    if (record === null) throw new AuthoringError(404, "COURSE_NOT_FOUND");
    return record;
  }

  /** 未配置 provider → 503 AI_UNAVAILABLE（绝不静默回落模板，v2 BLOCKER 1）。 */
  private requireGenerator(): OutlineGenerator {
    if (this.deps.generator === null) {
      throw new AuthoringError(
        503,
        "AI_UNAVAILABLE",
        "未配置 AI provider（需 AI_GATEWAY_BASE_URL 与 AI_GATEWAY_MODEL；开发离线模式可设 OUTLINE_GENERATOR=fake）"
      );
    }
    return this.deps.generator;
  }

  /** 生成统一入口：网关失败（AIGatewayError）映射 503 AI_UNAVAILABLE，其余原样上抛。 */
  private async runGenerator(input: OutlineGenerateInput): Promise<OutlineDraft> {
    const generator = this.requireGenerator();
    try {
      return await generator.generate(input);
    } catch (error) {
      if (error instanceof AIGatewayError) throw new AuthoringError(503, "AI_UNAVAILABLE", error.message);
      throw error;
    }
  }

  /** 读当前激活修订包；指针为空 / 包缺失或不可读 → null。 */
  private async readActivated(courseId: string): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) return null;
    return this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
  }

  /**
   * 生成大纲（架构决定 #8）：无 courseId，courseId 由 Idempotency-Key 确定性派生，
   * 重放同 key = 既有 course + draft 直接返回（不发事件、不调生成器）。全程课程级锁内。
   */
  async generateOutline(input: { userBrief: string }, idempotencyKey: string): Promise<GenerateOutlineResult> {
    const brief = input.userBrief.trim();
    if (brief === "") throw new AuthoringError(400, "INVALID_DRAFT", "userBrief 不能为空");
    const courseId = courseIdFromKey(idempotencyKey);
    return this.deps.lock.withLock(courseId, async () => {
      const existing = await this.deps.store.readCourse(courseId);
      if (existing !== null) {
        const draft = await this.deps.store.readDraft(courseId);
        if (draft !== null) {
          if (draft.userBrief !== brief) {
            throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已生成过不同 brief 的大纲");
          }
          return { courseId, draft: toDraftDTO(draft) };
        }
        // course 壳在但 draft 从未写入（生成中途崩溃残留）→ 下方重放补齐
        if (existing.currentSyllabusRevisionId !== null) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已激活过课程");
        }
      }

      const outline = await this.runGenerator({ userBrief: brief, base: null });
      const now = new Date().toISOString();
      if (existing === null) {
        const created = await this.deps.store.createCourse({
          courseId,
          title: outline.title,
          kind: "new",
          currentSyllabusRevisionId: null,
          createdAt: now
        });
        // 目录在但 course.json 缺（更早崩溃残留）→ 补写 course.json
        if (!created) {
          await this.deps.store.saveCourse({
            courseId,
            title: outline.title,
            kind: "new",
            currentSyllabusRevisionId: null,
            createdAt: now
          });
        }
      } else {
        // 崩溃残留壳：draft 缺失且从未激活 → 重写 course.json 使 title 与再生成一致
        await this.deps.store.saveCourse({ ...existing, title: outline.title });
      }

      const draft: SyllabusDraft = {
        courseId,
        title: outline.title,
        description: outline.description,
        teachingNorms: outline.teachingNorms,
        versionBlueprints: outline.versionBlueprints,
        userBrief: brief,
        draftRevision: 0,
        updatedAt: now
      };
      await this.deps.store.writeDraft(courseId, draft);
      return { courseId, draft: toDraftDTO(draft) };
    });
  }

  /**
   * NL 微调（spec §5.5「结合完整大纲上下文重新生成整份大纲」；架构决定 #8）：base = 现行
   * draft；无 draft 但有激活修订（且无任何快照阶段）→ 先派生工作副本（draftRevision 0，
   * title 取 course.json）再整份再生。幂等（PUT 必带 Idempotency-Key，spec §14.3）：
   * draft.lastRequest 记录最近一次成功写入的（key, requestHash）——同 key 同 body 重放返回
   * 现状（覆盖「写入成功但 HTTP 响应丢失」），同 key 异 body → 409 IDEMPOTENCY_KEY_REUSED。
   * draft.json 为单次原子写，天然无半写态：崩溃要么旧 draft（重试重放 applies 一次）、
   * 要么新 draft（lastRequest 已带凭据，重试直接返回现状）。
   */
  async fineTune(
    courseId: string,
    input: { feedback: string; expectedDraftRevision: number },
    idempotencyKey: string
  ): Promise<SyllabusCourseOverviewDTO> {
    const requestHash = hashRequest({ courseId, body: input });
    return this.deps.lock.withLock(courseId, async () => {
      const record = await this.requireCourse(courseId);
      let draft = await this.deps.store.readDraft(courseId);
      if (draft === null) {
        const activated = await this.readActivated(courseId);
        if (activated === null) {
          throw new AuthoringError(404, "DRAFT_NOT_FOUND", "没有可微调的 draft 或激活修订");
        }
        // fork：从当前激活修订派生工作副本（spec §5.6 无快照阶段允许微调并重新激活）
        draft = {
          courseId,
          title: record.title,
          description: activated.content.description,
          userBrief: activated.content.userBrief,
          teachingNorms: activated.content.teachingNorms,
          versionBlueprints: activated.content.versionBlueprints,
          draftRevision: 0,
          updatedAt: new Date().toISOString()
        };
      }
      // 幂等重放：同 key 同 body → 上次写入已落盘，返回现状；同 key 异 body → 409
      if (draft.lastRequest !== undefined && draft.lastRequest.key === idempotencyKey) {
        if (draft.lastRequest.requestHash !== requestHash) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已用于不同的微调请求");
        }
        return this.buildOverview(courseId);
      }
      if (draft.draftRevision !== input.expectedDraftRevision) {
        throw new AuthoringError(409, "DRAFT_STALE");
      }
      const tuned = await this.runGenerator({
        userBrief: draft.userBrief,
        base: {
          title: draft.title,
          description: draft.description,
          teachingNorms: draft.teachingNorms,
          versionBlueprints: draft.versionBlueprints
        },
        feedback: input.feedback
      });
      const next: SyllabusDraft = {
        courseId,
        title: tuned.title,
        description: tuned.description,
        teachingNorms: tuned.teachingNorms,
        versionBlueprints: tuned.versionBlueprints,
        userBrief: draft.userBrief,
        draftRevision: draft.draftRevision + 1,
        updatedAt: new Date().toISOString(),
        lastRequest: { key: idempotencyKey, requestHash }
      };
      await this.deps.store.writeDraft(courseId, next);
      return this.buildOverview(courseId);
    });
  }

  /** 制作端审阅/恢复一体化 DTO（draft/current/token/hasSnapshots）。 */
  async getOverview(courseId: string): Promise<SyllabusCourseOverviewDTO> {
    return this.buildOverview(courseId);
  }

  private async buildOverview(courseId: string): Promise<SyllabusCourseOverviewDTO> {
    const record = await this.requireCourse(courseId);
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    const draft = await this.deps.store.readDraft(courseId);
    let current: ActivatedSyllabusDTO | null = null;
    if (pointer.syllabusRevisionId !== null && pointer.revisionNumber !== null) {
      const parsed = await this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      if (parsed !== null) current = toActivatedDTO(parsed.content, parsed.manifest);
    }
    const hasSnapshots = await this.deps.store.hasAnySnapshot(courseId);
    return {
      courseId,
      title: record.title,
      kind: "new",
      hasSnapshots,
      locked: hasSnapshots,
      expectedCurrentSyllabusRevisionId: pointer.syllabusRevisionId,
      draft: draft === null ? null : toDraftDTO(draft),
      current
    };
  }

  /** 制作库「AI 课程」行：按 courseId 升序（store.listCourseIds 已排序）。 */
  async listAiCourses(): Promise<AiCourseSummaryRow[]> {
    const rows: AiCourseSummaryRow[] = [];
    for (const courseId of await this.deps.store.listCourseIds()) {
      const record = await this.deps.store.readCourse(courseId);
      if (record === null) continue;
      const draft = await this.deps.store.readDraft(courseId);
      if (draft !== null) {
        rows.push({
          courseId,
          title: record.title,
          state: "draft",
          currentSyllabusRevisionId: record.currentSyllabusRevisionId,
          draftRevision: draft.draftRevision,
          updatedAt: draft.updatedAt
        });
        continue;
      }
      const pointer = await this.deps.store.readCurrentPointer(courseId);
      if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) continue; // 崩溃残留空壳不列
      const parsed = await this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      rows.push({
        courseId,
        title: record.title,
        state: "activated",
        currentSyllabusRevisionId: pointer.syllabusRevisionId,
        draftRevision: null,
        updatedAt: parsed === null ? null : parsed.manifest.activatedAt
      });
    }
    return rows;
  }
}
