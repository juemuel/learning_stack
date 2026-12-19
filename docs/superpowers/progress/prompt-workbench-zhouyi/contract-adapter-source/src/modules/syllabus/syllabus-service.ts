import { createPromptSnapshot, DEVELOPMENT_PROMPTS, promptText } from "../prompts/prompt-bundle.js";
import { runtimeModeOf, runtimeModeSchema, type RuntimeMode, type RunIdentity } from "../../shared/adaptive-contracts.js";
import type { JobSummary } from "../adaptive/adaptive-generation-service.js";
import { createHash } from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { UserReference,
  ActivatedSyllabusDTO,
  ActivationIdentity,
  ActivateSyllabusResult,
  AiCourseSummaryRow,
  ApprovedContractDTO,
  LearningDesignContract,
  ContractDraftDTO,
  ContractDraftRecord,
  ContractRevisionContent,
  CourseSeed,
  GenerateOutlineResult,
  OutlineDraft,
  SyllabusCourseOverviewDTO,
  SyllabusCourseRecord,
  SyllabusCurrentPointer,
  SyllabusDraft,
  SyllabusDraftDTO,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import type { IdempotencyEvent } from "../../shared/authoring-contracts.js";
import type { IntegrityCourseResult, IntegrityResult } from "../../shared/api-contracts.js";
import { AIGatewayError } from "../ai/ai-gateway.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { EventLog } from "../authoring/event-log.js";
import type { ContractStore } from "./contract-store.js";
import type { PrefetchResult, VersionPrefetchScheduler } from "../generation/version-prefetch.js";
import { runContractQualityGate } from "./contract-quality-gate.js";
import type { ContractGenerateInput, ContractGenerator } from "./contract-generator.js";
import { courseIdFromKey, newContractRevisionId, newSyllabusRevisionId } from "./ids.js";
import { titleFromBrief } from "./outline-generator.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import type { SyllabusStore } from "./syllabus-store.js";

/** 局部 requestHash：与 authoring-service 的 3 行实现一致（架构决定：不跨模块导出再造共享依赖）。 */
function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** S-A 依赖：EventLog/CourseLock 由 app.ts 注入，与 AuthoringService 共享同一实例（架构决定 #5）。generator=null = 未配置 provider。 */
export interface SyllabusServiceDeps {
  store: SyllabusStore;
  /** 课程 Contract 独立存储（spec 2026-09-21 §13.1：与 SyllabusStore 同一 syllabus 根）。 */
  contractStore: ContractStore;
  contractGenerator: ContractGenerator | null;
  generator: OutlineGenerator | null;
  events: EventLog;
  lock: CourseLock;
  /** reconcileActivate 隔离孤儿 rev-N 包的目标目录（Task S-6/S-7 使用）。 */
  quarantineRoot: string;
  /** 激活后 v1 预生成调度（design 2026-09-24）：锁外调用；null = 不调度（测试/旧装配）。 */
  versionPrefetch?: VersionPrefetchScheduler | null;
  adaptiveActivation?: {
    prepareLocked(identity: RunIdentity): Promise<void>;
    afterCommitted(identity: RunIdentity): Promise<JobSummary>;
  };
}

function toDraftDTO(draft: SyllabusDraft): SyllabusDraftDTO {
  return {
    title: draft.title,
    description: draft.description,
    teachingNorms: draft.teachingNorms,
    versionBlueprints: draft.versionBlueprints,
    draftRevision: draft.draftRevision,
    userBrief: draft.userBrief,
    ...(draft.contractRevisionId === undefined ? {} : { contractRevisionId: draft.contractRevisionId })
  };
}

function toContractDraftDTO(draft: ContractDraftRecord): ContractDraftDTO {
  const { courseId, seed, draftRevision, contract, assumptions, evidence, unresolved, updatedAt } = draft;
  return { status: "draft", courseId, seed, draftRevision, contract, assumptions, evidence, unresolved, updatedAt };
}

function toApprovedContractDTO(
  courseId: string,
  revision: NonNullable<Awaited<ReturnType<ContractStore["readCurrentRevision"]>>>
): ApprovedContractDTO {
  const { manifest, content } = revision;
  return {
    status: "approved",
    courseId,
    contractRevisionId: manifest.contractRevisionId,
    revisionNumber: manifest.revisionNumber,
    approvedAt: manifest.approvedAt,
    seed: content.seed,
    draftRevision: content.draftRevision,
    contract: content.contract,
    assumptions: content.assumptions,
    evidence: content.evidence,
    unresolved: content.unresolved
  };
}

function toActivatedDTO(content: SyllabusRevisionContent, manifest: SyllabusManifest): ActivatedSyllabusDTO {
  return {
    syllabusRevisionId: manifest.syllabusRevisionId,
    revisionNumber: manifest.revisionNumber,
    activatedAt: manifest.activatedAt,
    baseSyllabusRevisionId: manifest.baseSyllabusRevisionId,
    content,
    runtimeMode: runtimeModeOf(content)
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
        "未配置 AI provider（需 LEARNING_STUDIO_AI_BASE_URL 与 LEARNING_STUDIO_AI_MODEL；开发离线模式可设 LEARNING_STUDIO_OUTLINE_GENERATOR=fake）"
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

  /** 未配置 contract provider → 503 AI_UNAVAILABLE（与大纲生成同一纪律）。 */
  private requireContractGenerator(): ContractGenerator {
    if (this.deps.contractGenerator === null) {
      throw new AuthoringError(
        503,
        "AI_UNAVAILABLE",
        "未配置 AI provider（需 LEARNING_STUDIO_AI_BASE_URL 与 LEARNING_STUDIO_AI_MODEL；开发离线模式可设 LEARNING_STUDIO_CONTRACT_GENERATOR=fake）"
      );
    }
    return this.deps.contractGenerator;
  }

  /**
   * Contract 推导统一入口：provider 失败 → 503；确定性质量门失败 → 503 CONTRACT_GATE_FAILED（不落盘）。
   * 有界自纠重试（真实 provider 验收发现：推理模型首过合规是概率性的）：schema/gate 失败时
   * 最多再试 1 次，并把失败原因作为 feedback 回传给生成器自纠；两次皆败才对外受控失败。
   * 失败路径不落盘，重试不破坏幂等（成功前无持久副作用）。
   */
  private async runContractGenerator(input: ContractGenerateInput): Promise<ContractDraftRecord> {
    input = structuredClone(input);
    const originalGenerator = this.requireContractGenerator();
    const generator = originalGenerator.freezePrompts?.() ?? originalGenerator;
    const MAX_ATTEMPTS = 2;
    let lastFailure: { code: "AI_UNAVAILABLE" | "CONTRACT_GATE_FAILED"; message: string } | undefined;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const retryInput: ContractGenerateInput =
        attempt === 1
          ? input
          : {
              ...input,
              feedback: generator.retryFeedback?.(lastFailure!.message) ?? promptText(createPromptSnapshot(DEVELOPMENT_PROMPTS),"shared.contract-retry.guidance",{message:lastFailure!.message})
            };
      let draft: ContractDraftRecord;
      try {
        draft = await generator.generate(retryInput);
      } catch (error) {
        if (error instanceof AIGatewayError) {
          lastFailure = { code: error.reason === "INVALID_RESPONSE" ? "CONTRACT_GATE_FAILED" : "AI_UNAVAILABLE", message: error.message };
          if (attempt < MAX_ATTEMPTS && error.reason === "INVALID_RESPONSE") continue;
          throw new AuthoringError(503, "AI_UNAVAILABLE", error.message);
        }
        throw error;
      }
      const gate = runContractQualityGate({ draft: { ...draft, courseId: input.courseId } });
      if (gate.ok) {
        // 存储身份与 seed 形状以服务层为准（生成器不负责 courseId/draftRevision 的可信赋值；
        // seed 统一补齐 references 数组，保证重放比较的字节稳定性）
        return {
          ...draft,
          courseId: input.courseId,
          draftRevision: input.draftRevision,
          seed: { seed: draft.seed.seed, references: draft.seed.references ?? [], source: "user" }
        };
      }
      lastFailure = { code: "CONTRACT_GATE_FAILED", message: gate.issues.join("；") };
    }
    throw new AuthoringError(503, lastFailure?.code ?? "AI_UNAVAILABLE", `课程设计未通过确定性质量门：${lastFailure?.message ?? "未知原因"}`);
  }

  /** 课程壳（Contract 阶段）：无大纲也可先立 course.json；title 由 seed 派生，激活时由大纲覆盖。 */
  private async ensureCourseShell(courseId: string, title: string): Promise<void> {
    const existing = await this.deps.store.readCourse(courseId);
    const now = new Date().toISOString();
    if (existing === null) {
      const created = await this.deps.store.createCourse({ courseId, title, kind: "new", currentSyllabusRevisionId: null, createdAt: now });
      if (!created) {
        await this.deps.store.saveCourse({ courseId, title, kind: "new", currentSyllabusRevisionId: null, createdAt: now });
      }
    } else {
      await this.deps.store.saveCourse({ ...existing, title });
    }
  }

  /**
   * 自主课程设计入口（spec 2026-09-21 §7）：一句 seed → Contract Draft。
   * courseId 由 Idempotency-Key 确定性派生；只落 Contract Draft，不创建大纲草稿
   * （「已生成设计、尚无大纲」是合法持久状态）。同 key 同 seed 重放幂等。
   */
  async generateContract(input: { seed: string; references?: UserReference[] }, idempotencyKey: string): Promise<{ courseId: string; contractDraft: ContractDraftDTO }> {
    const seedText = input.seed.trim();
    if (seedText === "") throw new AuthoringError(400, "INVALID_SEED", "seed 不能为空");
    const references = input.references ?? [];
    const seed: CourseSeed = { seed: seedText, references, source: "user" };
    const courseId = courseIdFromKey(idempotencyKey);
    return this.deps.lock.withLock(courseId, async () => {
      const existingDraft = await this.deps.contractStore.readDraft(courseId);
      if (existingDraft !== null) {
        if (JSON.stringify(existingDraft.seed) !== JSON.stringify(seed)) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已生成过不同 seed 的课程设计");
        }
        return { courseId, contractDraft: toContractDraftDTO(existingDraft) };
      }
      const course = await this.deps.store.readCourse(courseId);
      if (course !== null && (await this.deps.contractStore.readCurrentRevision(courseId)) !== null) {
        throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已批准过课程设计");
      }

      const draft = await this.runContractGenerator({ courseId, draftRevision: 0, seed });
      await this.ensureCourseShell(courseId, titleFromBrief(seedText));
      await this.deps.contractStore.writeDraft(courseId, draft);
      return { courseId, contractDraft: toContractDraftDTO(draft) };
    });
  }

  /** Contract 读取：优先已批准 revision，其次草稿；两者皆无 → 404 CONTRACT_NOT_FOUND。 */
  async getContract(courseId: string): Promise<ContractDraftDTO | ApprovedContractDTO> {
    await this.requireCourse(courseId);
    const approved = await this.deps.contractStore.readCurrentRevision(courseId);
    if (approved !== null) return toApprovedContractDTO(courseId, approved);
    const draft = await this.deps.contractStore.readDraft(courseId);
    if (draft !== null) return toContractDraftDTO(draft);
    throw new AuthoringError(404, "CONTRACT_NOT_FOUND", "该课程没有课程设计草稿或已批准修订");
  }

  /**
   * 自然语言修改 Contract Draft（spec §7.3）：整份重新推导为 draftRevision+1。
   * 无草稿但有已批准修订 → fork 派生新草稿（不原地改已批准内容）。幂等凭据
   * 存 draft.lastRequest（同键同体重放 / 同键异体 409）。
   */
  async reviseContract(
    courseId: string,
    input: { feedback: string; expectedDraftRevision: number },
    idempotencyKey: string
  ): Promise<ContractDraftDTO> {
    const requestHash = hashRequest({ courseId, body: input });
    return this.deps.lock.withLock(courseId, async () => {
      await this.requireCourse(courseId);
      let draft = await this.deps.contractStore.readDraft(courseId);
      if (draft === null) {
        const approved = await this.deps.contractStore.readCurrentRevision(courseId);
        if (approved === null) throw new AuthoringError(404, "CONTRACT_DRAFT_NOT_FOUND", "没有可修改的课程设计草稿");
        draft = {
          courseId,
          seed: approved.content.seed,
          draftRevision: 0,
          contract: approved.content.contract,
          assumptions: approved.content.assumptions,
          evidence: approved.content.evidence,
          unresolved: approved.content.unresolved,
          updatedAt: new Date().toISOString()
        };
      }
      if (draft.lastRequest !== undefined && draft.lastRequest.key === idempotencyKey) {
        if (draft.lastRequest.requestHash !== requestHash) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已用于不同的修改请求");
        }
        return toContractDraftDTO(draft);
      }
      if (draft.draftRevision !== input.expectedDraftRevision) {
        throw new AuthoringError(409, "CONTRACT_DRAFT_STALE");
      }
      const revised = await this.runContractGenerator({
        courseId,
        draftRevision: draft.draftRevision + 1,
        seed: draft.seed,
        current: draft,
        feedback: input.feedback
      });
      const next: ContractDraftRecord = {
        ...revised,
        courseId,
        seed: draft.seed,
        draftRevision: draft.draftRevision + 1,
        lastRequest: { key: idempotencyKey, requestHash }
      };
      await this.deps.contractStore.writeDraft(courseId, next);
      return toContractDraftDTO(next);
    });
  }

  /**
   * 确认课程设计（spec §7.3）：确定性 gate 复检 → 凭据（approve.json）先行 →
   * 不可变 rev-N 包 → current 指针 → 删草稿。崩溃恢复：凭据先行使同 key 重放
   * 收敛到同一（contractRevisionId, revisionNumber）；包缺则由仍在的草稿确定性重建。
   */
  async approveContract(courseId: string, input: { expectedDraftRevision: number }, idempotencyKey: string): Promise<ApprovedContractDTO> {
    const requestHash = hashRequest({ courseId, body: input });
    return this.deps.lock.withLock(courseId, async () => {
      await this.requireCourse(courseId);
      const stamp = await this.deps.contractStore.readApproveStamp(courseId);
      const stampIsOurs = stamp !== null && stamp.key === idempotencyKey;
      if (stampIsOurs && stamp!.requestHash !== requestHash) {
        throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已用于不同的批准请求");
      }
      if (stampIsOurs) {
        // 重放/崩溃恢复：包与指针已可见 → 幂等返回同一 revision（草稿已删是正常终态）
        const revision = await this.deps.contractStore.readRevision(courseId, `rev-${stamp!.revisionNumber}`);
        if (revision !== null && revision.manifest.contractRevisionId === stamp!.contractRevisionId) {
          const current = await this.deps.contractStore.readCurrentRevision(courseId);
          if (current === null || current.manifest.contractRevisionId !== stamp!.contractRevisionId) {
            await this.deps.contractStore.writeCurrentPointer(courseId, revision.manifest);
          }
          await this.deps.contractStore.deleteDraft(courseId); // 幂等（rm force）
          return toApprovedContractDTO(courseId, revision);
        }
        // 包缺失（stamp 后、包前崩溃）→ 落到下方用仍在的草稿按同一 (id, number) 重建
      }

      const draft = await this.deps.contractStore.readDraft(courseId);
      if (draft === null) throw new AuthoringError(404, "CONTRACT_DRAFT_NOT_FOUND", "没有可批准的课程设计草稿");
      if (draft.draftRevision !== input.expectedDraftRevision) {
        throw new AuthoringError(409, "CONTRACT_DRAFT_STALE");
      }
      const gate = runContractQualityGate({ draft });
      if (!gate.ok) {
        throw new AuthoringError(503, "CONTRACT_GATE_FAILED", `课程设计未通过确定性质量门：${gate.issues.join("；")}`);
      }

      const revisionNumber = stampIsOurs ? stamp!.revisionNumber : await this.deps.contractStore.nextRevisionNumber(courseId);
      const contractRevisionId = stampIsOurs ? stamp!.contractRevisionId : newContractRevisionId();
      const content: ContractRevisionContent = {
        ...(draft.generationResponseRaw === undefined ? {} : { generationResponseRaw: draft.generationResponseRaw }),
        ...(draft.evidencePathNormalization === undefined ? {} : { evidencePathNormalization: draft.evidencePathNormalization }),
        seed: draft.seed,
        draftRevision: draft.draftRevision,
        contract: draft.contract,
        assumptions: draft.assumptions,
        evidence: draft.evidence,
        unresolved: draft.unresolved
      };

      await this.deps.contractStore.writeApproveStamp(courseId, { key: idempotencyKey, requestHash, contractRevisionId, revisionNumber });
      const manifest = await this.deps.contractStore.writeRevisionPackage(courseId, `rev-${revisionNumber}`, content, contractRevisionId);
      await this.deps.contractStore.writeCurrentPointer(courseId, manifest);
      await this.deps.contractStore.deleteDraft(courseId);
      return toApprovedContractDTO(courseId, { manifest, content });
    });
  }

  /**
   * 正式大纲生成（spec §7.4）：只消费已批准 Contract——revision 缺失或不是
   * current → 409 CONTRACT_NOT_APPROVED。草稿绑定 contractRevisionId（Task 4
   * 扩展到激活包）。同 key 同 revision 重放幂等。
   */
  async generateOutlineFromContract(courseId: string, contractRevisionId: string, idempotencyKey: string): Promise<GenerateOutlineResult> {
    const requestHash = hashRequest({ courseId, contractRevisionId });
    return this.deps.lock.withLock(courseId, async () => {
      await this.requireCourse(courseId);
      // 冻结（design 2026-09-24 §2）：已激活 current → 拒绝再生成大纲草稿
      const pointerNow = await this.deps.store.readCurrentPointer(courseId);
      if (pointerNow.syllabusRevisionId !== null) {
        throw new AuthoringError(409, "SYLLABUS_LOCKED", "大纲已激活（最终确认）；激活后不可再生成或修改大纲，如需调整请新建课程");
      }
      const approved = await this.deps.contractStore.readCurrentRevision(courseId);
      if (approved === null || approved.manifest.contractRevisionId !== contractRevisionId) {
        throw new AuthoringError(409, "CONTRACT_NOT_APPROVED", "必须先确认课程设计（approve）且 revision 仍为当前生效版本");
      }

      const existing = await this.deps.store.readDraft(courseId);
      if (existing !== null && existing.contractRevisionId === contractRevisionId) {
        if (existing.lastRequest?.key === idempotencyKey) {
          return { courseId, draft: toDraftDTO(existing) };
        }
        if (existing.lastRequest !== undefined && existing.lastRequest.key === idempotencyKey && existing.lastRequest.requestHash !== requestHash) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
        }
      }

      const seedText = approved.content.seed.seed;
      const references = approved.content.seed.references ?? [];
      // Task 4（spec §7.4）：大纲消费已批准 Contract 本体，不得重新推导教学规则
      const outline = await this.runGenerator({
        userBrief: seedText,
        base: null,
        references,
        approvedContract: approved.content.contract
      });
      const draft: SyllabusDraft = {
        courseId,
        title: outline.title,
        description: outline.description,
        teachingNorms: outline.teachingNorms,
        versionBlueprints: outline.versionBlueprints,
        userBrief: seedText,
        references,
        draftRevision: 0,
        updatedAt: new Date().toISOString(),
        contractRevisionId,
        lastRequest: { key: idempotencyKey, requestHash }
      };
      await this.deps.store.writeDraft(courseId, draft);
      return { courseId, draft: toDraftDTO(draft) };
    });
  }

  /** 读当前激活修订包；指针为空 / 包缺失或不可读 → null。 */
  private async readActivated(courseId: string): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) return null;
    return this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
  }

  /**
   * 幂等重放视图（v2 评审修复）：按 completed 事件 result 记录的修订重建**原激活结果**，
   * 而非课程当前状态——即便此后已有更新的激活（rev-2），旧 key 的重放仍返回它自己的 rev-1。
   * title 也取原修订 manifest.courseTitle（rev-1/rev-2 标题可能不同，当前 course.json 是最新者的）。
   * rev 包不可变且从不删除（孤儿只隔离未闭合者），result 指向的包必然可读；
   * 防御性兜底：result 缺失或包不可读时退回当前现状。
   */
  private async buildReplayOverview(courseId: string, result: unknown): Promise<SyllabusCourseOverviewDTO> {
    const activation = result as { syllabusRevisionId?: unknown; revisionNumber?: unknown } | null | undefined;
    if (
      activation !== null && typeof activation === "object" &&
      typeof activation.syllabusRevisionId === "string" &&
      typeof activation.revisionNumber === "number" && Number.isInteger(activation.revisionNumber) && activation.revisionNumber >= 1
    ) {
      const parsed = await this.deps.store.readRevision(courseId, `rev-${activation.revisionNumber}`);
      if (parsed !== null && parsed.manifest.syllabusRevisionId === activation.syllabusRevisionId) {
        const hasSnapshots = await this.deps.store.hasAnySnapshot(courseId);
        return {
          courseId,
          title: parsed.manifest.courseTitle,
          kind: "new",
          hasSnapshots,
          locked: hasSnapshots,
          expectedCurrentSyllabusRevisionId: activation.syllabusRevisionId,
          draft: null,
          current: toActivatedDTO(parsed.content, parsed.manifest)
        };
      }
    }
    return this.buildOverview(courseId);
  }

  /**
   * 生成大纲（架构决定 #8）：无 courseId，courseId 由 Idempotency-Key 确定性派生，
   * 重放同 key = 既有 course + draft 直接返回（不发事件、不调生成器）。全程课程级锁内。
   */
  async generateOutline(input: { userBrief: string; references?: UserReference[] }, idempotencyKey: string): Promise<GenerateOutlineResult> {
    const brief = input.userBrief.trim();
    if (brief === "") throw new AuthoringError(400, "INVALID_DRAFT", "userBrief 不能为空");
    const references = input.references ?? [];
    const courseId = courseIdFromKey(idempotencyKey);
    return this.deps.lock.withLock(courseId, async () => {
      const existing = await this.deps.store.readCourse(courseId);
      if (existing !== null) {
        const draft = await this.deps.store.readDraft(courseId);
        if (draft !== null) {
          if (draft.userBrief !== brief || JSON.stringify(draft.references ?? []) !== JSON.stringify(references)) {
            throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已生成过不同目标或参考资料的大纲");
          }
          return { courseId, draft: toDraftDTO(draft) };
        }
        // course 壳在但 draft 从未写入（生成中途崩溃残留）→ 下方重放补齐
        if (existing.currentSyllabusRevisionId !== null) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已激活过课程");
        }
      }

      const outline = await this.runGenerator({ userBrief: brief, base: null, references });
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
        references,
        draftRevision: 0,
        updatedAt: now
      };
      await this.deps.store.writeDraft(courseId, draft);
      // §13.5 兼容 shim：旧 userBrief 端点在 provider 可用时同步派生并持久化
      // **未批准**的 Contract Draft（正式 Version 生成仍必须显式 approve）。
      // 派生/gate 失败不破坏旧链路（shim 的存在意义是旧验收与旧客户端可读）。
      if (this.deps.contractGenerator !== null && (await this.deps.contractStore.readDraft(courseId)) === null) {
        try {
          const contractDraft = await this.runContractGenerator({
            courseId,
            draftRevision: 0,
            seed: { seed: brief, references, source: "user" }
          });
          await this.deps.contractStore.writeDraft(courseId, contractDraft);
        } catch {
          // best-effort：不因 contract 派生失败使旧大纲生成失败
        }
      }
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
      // 冻结（design 2026-09-24 §2，supersede S-A §5.6 fork 条款）：已激活 current → 拒绝微调
      const pointerNow = await this.deps.store.readCurrentPointer(courseId);
      if (pointerNow.syllabusRevisionId !== null) {
        throw new AuthoringError(409, "SYLLABUS_LOCKED", "大纲已激活（最终确认）；激活后不可微调或重新激活，如需调整请新建课程");
      }
      let draft = await this.deps.store.readDraft(courseId);
      if (draft === null) {
        throw new AuthoringError(404, "DRAFT_NOT_FOUND", "没有可微调的大纲草稿；大纲激活后已冻结（最终确认）");
      }
      void record;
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
      // Task 4：草稿绑定 Contract 时，微调必须仍以该（且为 current 的）已批准 Contract 为教学权威；
      // 绑定过期（已批准更新 revision）→ 拒绝，需从新 Contract 重新生成大纲。
      let approvedContract: LearningDesignContract | undefined;
      if (draft.contractRevisionId !== undefined) {
        const current = await this.deps.contractStore.readCurrentRevision(courseId);
        if (current === null || current.manifest.contractRevisionId !== draft.contractRevisionId) {
          throw new AuthoringError(409, "CONTRACT_NOT_APPROVED", "大纲绑定的课程设计已不是当前生效版本；请从新 Contract 重新生成大纲");
        }
        approvedContract = current.content.contract;
      }
      const tuned = await this.runGenerator({
        userBrief: draft.userBrief,
        base: {
          title: draft.title,
          description: draft.description,
          teachingNorms: draft.teachingNorms,
          versionBlueprints: draft.versionBlueprints
        },
        feedback: input.feedback,
        references: draft.references ?? [],
        ...(approvedContract === undefined ? {} : { approvedContract })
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
        lastRequest: { key: idempotencyKey, requestHash },
        ...(draft.contractRevisionId === undefined ? {} : { contractRevisionId: draft.contractRevisionId })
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
      // 冻结语义（design 2026-09-24 §2）：locked = 存在已激活 current（不再是「存在快照」）
      locked: pointer.syllabusRevisionId !== null,
      expectedCurrentSyllabusRevisionId: pointer.syllabusRevisionId,
      draft: draft === null ? null : toDraftDTO(draft),
      current
    };
  }

  /** 制作库「AI 课程」行：按 courseId 升序（store.listCourseIds 已排序）。单课损坏不拖垮整页（v2 复审收口）。 */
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
          contractRevisionId: draft.contractRevisionId ?? null,
          updatedAt: draft.updatedAt
        });
        continue;
      }
      let pointer;
      try {
        pointer = await this.deps.store.readCurrentPointer(courseId);
      } catch {
        // current.json 损坏：降级可见（course.json 镜像字段），不隐藏课程也不中断列表；修复交恢复/运维
        rows.push({
          courseId,
          title: record.title,
          state: "activated",
          currentSyllabusRevisionId: record.currentSyllabusRevisionId,
          draftRevision: null,
          contractRevisionId: null,
          updatedAt: null
        });
        continue;
      }
      if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) {
        const contractDraft = await this.deps.contractStore.readDraft(courseId);
        if (contractDraft !== null) {
          rows.push({
            courseId,
            title: record.title,
            state: "contract-draft",
            currentSyllabusRevisionId: record.currentSyllabusRevisionId,
            draftRevision: contractDraft.draftRevision,
            contractRevisionId: null,
            updatedAt: contractDraft.updatedAt
          });
          continue;
        }
        const approvedContract = await this.deps.contractStore.readCurrentRevision(courseId);
        if (approvedContract !== null) {
          rows.push({
            courseId,
            title: record.title,
            state: "contract-approved",
            currentSyllabusRevisionId: record.currentSyllabusRevisionId,
            draftRevision: null,
            contractRevisionId: approvedContract.manifest.contractRevisionId,
            updatedAt: approvedContract.manifest.approvedAt
          });
        }
        continue;
      }
      const parsed = await this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      rows.push({
        courseId,
        title: record.title,
        state: "activated",
        currentSyllabusRevisionId: pointer.syllabusRevisionId,
        draftRevision: null,
        contractRevisionId: parsed?.content.contractRevisionId ?? null,
        updatedAt: parsed === null ? null : parsed.manifest.activatedAt
      });
    }
    return rows;
  }

  /**
   * 事件化激活（spec §5.6/§5.7）：课程级锁内完成 appendStarted → durable mutation → completed。
   * durable mutation 顺序：**原子 rev-N 包 rename 成功之后**才写 current.json 指针（指针绝不
   * 指向不存在/不完整包，spec §5.7），再删 draft、更新 course、写 completed。
   * 幂等闸：同 key 已完成 → 直接返回既有结果；同 key 已 started（上次崩溃）→ 先 reconcileActivate
   * 再决定（§15「绝不跳过 started 事件」）。
   */
  async activate(
    courseId: string,
    input: { expectedCurrentSyllabusRevisionId: string | null; expectedDraftRevision: number; runtimeMode?: RuntimeMode },
    idempotencyKey: string
  ): Promise<ActivateSyllabusResult> {
    const runtimeMode = runtimeModeSchema.parse(input.runtimeMode ?? "version-snapshot");
    const body = { expectedCurrentSyllabusRevisionId: input.expectedCurrentSyllabusRevisionId, expectedDraftRevision: input.expectedDraftRevision, runtimeMode };
    const requestHash = hashRequest({ courseId, body });
    // Historical events hashed a body without mode. Only default/explicit legacy may replay that identity.
    const historicalHash = runtimeMode === "version-snapshot"
      ? hashRequest({ courseId, body: { expectedCurrentSyllabusRevisionId: input.expectedCurrentSyllabusRevisionId, expectedDraftRevision: input.expectedDraftRevision } })
      : null;
    const matchesHash = (hash: string) => hash === requestHash || hash === historicalHash;
    const result = await this.deps.lock.withLock(courseId, async () => {
      await this.requireCourse(courseId);

      const completed = await this.deps.events.completedEvent(idempotencyKey);
      if (completed !== null && completed.action === "syllabus-activate") {
        if (completed.courseId !== courseId || !matchesHash(completed.requestHash)) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
        }
        // 重放返回**本次激活的原结果**（result 记录的修订），不是课程当前状态：
        // 若此后已有其他激活（rev-2），key A 的重放仍返回 rev-1。
        return { courseId, overview: await this.buildReplayOverview(courseId, completed.result) };
      }
      const priorStarted = (await this.deps.events.startedEvents()).find(
        (e) => e.key === idempotencyKey && e.action === "syllabus-activate"
      );
      if (priorStarted !== undefined) {
        if (priorStarted.courseId !== courseId || !matchesHash(priorStarted.requestHash)) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
        }
        // 从不跳过 started：先对账（§5.7），能闭合则补 completed 并幂等返回
        await this.reconcileActivate(priorStarted);
        const after = await this.deps.events.latestTerminal(idempotencyKey);
        if (after !== null && after.phase === "completed") {
          if (after.courseId !== courseId || !matchesHash(after.requestHash)) {
            throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
          }
          return { courseId, overview: await this.buildReplayOverview(courseId, after.result) };
        }
      }

      const pointer = await this.deps.store.readCurrentPointer(courseId);
      // 冻结（design 2026-09-24 §2）：已激活 current → 再激活一律拒绝（含旧 token；
      // 同 key 重放已在上方 completed/priorStarted 分支幂等返回，不经过此处）
      if (pointer.syllabusRevisionId !== null) {
        throw new AuthoringError(409, "SYLLABUS_LOCKED", "大纲已激活（最终确认）；不可重复激活或修改，如需调整请新建课程");
      }
      if (pointer.syllabusRevisionId !== input.expectedCurrentSyllabusRevisionId) {
        throw new AuthoringError(409, "SYLLABUS_CHANGED");
      }
      const draft = await this.deps.store.readDraft(courseId);
      if (draft === null) throw new AuthoringError(404, "DRAFT_NOT_FOUND");
      if (draft.draftRevision !== input.expectedDraftRevision) {
        throw new AuthoringError(409, "DRAFT_STALE");
      }

      const revisionNumber = await this.deps.store.nextRevisionNumber(courseId);
      const revisionId = `rev-${revisionNumber}`;
      const targetSyllabusRevisionId = newSyllabusRevisionId();
      const content: SyllabusRevisionContent = {
        runtimeMode,
        description: draft.description,
        userBrief: draft.userBrief,
        teachingNorms: draft.teachingNorms,
        versionBlueprints: draft.versionBlueprints,
        references: draft.references,
        // Task 4：绑定随激活进入不可变包（shim/历史草稿无绑定 = 不写字段）
        ...(draft.contractRevisionId === undefined ? {} : { contractRevisionId: draft.contractRevisionId })
      };

      const startedEvent = await this.deps.events.appendStarted({
        key: idempotencyKey,
        courseId,
        action: "syllabus-activate",
        requestHash,
        targetSyllabusRevisionId
      });
      const activation: ActivationIdentity = {
        eventId: startedEvent.id,
        key: idempotencyKey,
        requestHash,
        targetSyllabusRevisionId
      };

      try {
        // ① 原子 rev-N 包（.activating-<eventId>/ → 校验 → rename；courseTitle 随包留存）
        await this.deps.store.writeRevisionPackage(courseId, revisionId, content, activation, pointer.syllabusRevisionId, draft.title);
        // ② 包 rename 成功后才写指针（指针绝不指向不存在的包）
        const newPointer: SyllabusCurrentPointer = {
          syllabusRevisionId: targetSyllabusRevisionId,
          revisionNumber,
          activation
        };
        await this.deps.store.writeCurrentPointer(courseId, newPointer);
        // ③ 先存标题与 current（courseTitle 已在不可变包里，此后任何崩溃都可恢复）
        const record = await this.requireCourse(courseId);
        await this.deps.store.saveCourse({ ...record, title: draft.title, currentSyllabusRevisionId: targetSyllabusRevisionId });
        // ④ 再删 draft
        await this.deps.store.deleteDraft(courseId);
        await this.prepareAdaptiveLocked(courseId, targetSyllabusRevisionId, content);
        // ⑤ completed 只在全部收尾成功后写
        await this.deps.events.appendTerminal(startedEvent, "completed", {
          syllabusRevisionId: targetSyllabusRevisionId,
          revisionNumber
        });
        return { courseId, overview: await this.buildOverview(courseId) };
      } catch (error) {
        // durable mutation 中途异常：原地对账决定最终状态（已提交 → 补 completed 幂等返回成功；否则写 aborted 后仍抛原始错误）
        await this.reconcileActivate(startedEvent).catch(() => {});
        const after = await this.deps.events.latestTerminal(idempotencyKey);
        if (after !== null && after.phase === "completed") {
          return { courseId, overview: await this.buildOverview(courseId) };
        }
        throw error;
      }
    });

    // 锁外预生成 v1（design 2026-09-24 §1/§4）：激活事务已提交、课程锁已释放；
    // 覆盖新激活与 completed 重放两条路径（调度器内部幂等，重放返回 existing-job/快照）。
    // 调度失败只记日志，不撤销已完成的激活。
    const current = result.overview.current;
    if (current && runtimeModeOf(current.content) === "adaptive-activity") {
      const first = current.content.versionBlueprints[0];
      if (first && this.deps.adaptiveActivation) {
        await this.deps.adaptiveActivation.afterCommitted({ courseId, syllabusRevisionId: current.syllabusRevisionId, blueprintId: first.id, learnerId: "default" }).catch(() => {});
      }
      return result;
    }
    const firstVersionPrefetch = await this.scheduleFirstVersionAfterActivation(courseId);
    return firstVersionPrefetch === null ? result : { ...result, firstVersionPrefetch };
  }

  private async prepareAdaptiveLocked(courseId: string, syllabusRevisionId: string, content: SyllabusRevisionContent): Promise<void> {
    if (runtimeModeOf(content) !== "adaptive-activity" || !this.deps.adaptiveActivation) return;
    const first = content.versionBlueprints[0];
    if (first) await this.deps.adaptiveActivation.prepareLocked({ courseId, syllabusRevisionId, blueprintId: first.id, learnerId: "default" });
  }

  /** 激活后预生成当前大纲第一个 Version（锁外调用；未装配调度器 → null）。 */
  private async scheduleFirstVersionAfterActivation(courseId: string): Promise<PrefetchResult | null> {
    if (this.deps.versionPrefetch == null) return null;
    try {
      const pointer = await this.deps.store.readCurrentPointer(courseId);
      if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) return null;
      const parsed = await this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      if (parsed === null || parsed.content.versionBlueprints.length === 0 || runtimeModeOf(parsed.content) !== "version-snapshot") return null;
      const first = parsed.content.versionBlueprints[0]!;
      return await this.deps.versionPrefetch.schedule({
        courseId,
        syllabusRevisionId: pointer.syllabusRevisionId,
        blueprintId: first.id,
        reason: "syllabus-activated"
      });
    } catch (error) {
      console.warn("[syllabus] v1 prefetch failed:", error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  /**
   * 激活崩溃闭环（spec §5.7 / §15）：只处理 syllabus-activate 的 started 事件（authoring 事件
   * 跳过，skip-guard）。三支判定（v2 修订：全字段身份核对 + 收尾不吞错）：
   * ① current.json 指向 target 且指针 activation identity（eventId/key/requestHash/target）与
   *    started 全同、rev-N 包完整（manifest 身份全字段匹配 + content.json 实际字节 sha 通过）
   *    → 依次执行收尾修复（删 draft → 更新 course.currentSyllabusRevisionId）后补 completed；
   *    **收尾任一步失败即抛出，事件保持 started**（不吞错、不先写 completed），下次对账重试；
   * ② current.json 指向 target 但身份不同（§15 反例）→ 保持 started，不补 completed、不隔离，
   *    交运维按日志裁决；
   * ③ current.json 指向别处/空 → 隔离与本次事件同 key+requestHash 的孤儿 rev 包，写 aborted
   *    （原大纲保持有效）。
   */
  async reconcileActivate(event: IdempotencyEvent): Promise<void> {
    if (event.action !== "syllabus-activate" || event.phase !== "started") return;
    if (event.targetSyllabusRevisionId === undefined) return;
    const { courseId, key, requestHash, targetSyllabusRevisionId } = event;
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    const identity = pointer.activation;
    const pointerIsOurs =
      pointer.syllabusRevisionId === targetSyllabusRevisionId &&
      pointer.revisionNumber !== null &&
      identity !== null &&
      identity.eventId === event.id &&
      identity.key === key &&
      identity.requestHash === requestHash &&
      identity.targetSyllabusRevisionId === targetSyllabusRevisionId;

    if (pointer.syllabusRevisionId === targetSyllabusRevisionId) {
      if (!pointerIsOurs) return; // ② 身份不同 → 保持 started
      if (pointer.revisionNumber === null) return;
      if (!(await this.activationPackageCommitted(courseId, `rev-${pointer.revisionNumber}`, event))) return; // 包缺/身份不符/sha 不符 → 保持 started
      // ① 收尾修复：标题以不可变 manifest.courseTitle 为准（draft 可能已删），全部成功后才 completed
      const manifest = await this.deps.store.readManifest(courseId, `rev-${pointer.revisionNumber}`);
      if (manifest === null) return; // manifest 突然不可读 → 保持 started，下次再试
      const record = await this.deps.store.readCourse(courseId);
      if (record === null) throw new Error(`course record missing during activation reconcile: ${courseId}`);
      if (record.currentSyllabusRevisionId !== targetSyllabusRevisionId || record.title !== manifest.courseTitle) {
        await this.deps.store.saveCourse({
          ...record,
          title: manifest.courseTitle,
          currentSyllabusRevisionId: targetSyllabusRevisionId
        });
      }
      await this.deps.store.deleteDraft(courseId);
      const revision = await this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      if (revision) await this.prepareAdaptiveLocked(courseId, targetSyllabusRevisionId, revision.content);
      await this.deps.events.appendTerminal(event, "completed", {
        syllabusRevisionId: pointer.syllabusRevisionId,
        revisionNumber: pointer.revisionNumber
      });
      return;
    }
    // ③ durable mutation 未完成：隔离孤儿包并写 aborted
    await this.quarantineOrphansOf(courseId, key, requestHash);
    await this.deps.events.appendTerminal(event, "aborted");
  }

  /**
   * rev-N 包对本次事件是否已提交（v2 修订：全字段身份核对）：
   * manifest 可读且 schema 合法；revisionId/revisionNumber/courseId 自洽；
   * activation 的 eventId/key/requestHash/targetSyllabusRevisionId 与事件全同；
   * content.json **实际字节** sha256 与 manifest.contentSha256 一致。
   */
  private async activationPackageCommitted(courseId: string, revisionId: string, event: IdempotencyEvent): Promise<boolean> {
    const manifest = await this.deps.store.readManifest(courseId, revisionId);
    if (manifest === null) return false;
    if (manifest.revisionId !== revisionId) return false;
    if (manifest.courseId !== event.courseId) return false;
    if (manifest.revisionNumber !== Number(revisionId.replace("rev-", ""))) return false;
    if (manifest.syllabusRevisionId !== event.targetSyllabusRevisionId) return false; // 顶层修订 id 也必须同源（v2 评审闭合）
    if (manifest.activation.eventId !== event.id) return false;
    if (manifest.activation.key !== event.key) return false;
    if (manifest.activation.requestHash !== event.requestHash) return false;
    if (manifest.activation.targetSyllabusRevisionId !== event.targetSyllabusRevisionId) return false;
    const actualSha = await this.deps.store.contentSha256(courseId, revisionId);
    return actualSha !== null && actualSha === manifest.contentSha256;
  }

  /** 隔离与 (key, requestHash) 匹配且非当前指针的孤儿 rev 包（当前指针所在包永不隔离）。 */
  private async quarantineOrphansOf(courseId: string, key: string, requestHash: string): Promise<void> {
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    for (const revisionId of await this.deps.store.listRevisions(courseId)) {
      if (pointer.revisionNumber !== null && revisionId === `rev-${pointer.revisionNumber}`) continue;
      const manifest = await this.deps.store.readManifest(courseId, revisionId);
      if (manifest === null) continue;
      if (manifest.activation.key !== key || manifest.activation.requestHash !== requestHash) continue;
      await this.quarantineRevision(courseId, revisionId);
    }
  }

  /** 把 rev-N 包目录移入 quarantine/<courseId>-<revisionId>（孤儿隔离）。 */
  private async quarantineRevision(courseId: string, revisionId: string): Promise<void> {
    const source = join(this.deps.store.syllabusRoot, courseId, revisionId);
    await mkdir(this.deps.quarantineRoot, { recursive: true });
    const dest = join(this.deps.quarantineRoot, `${courseId}-${revisionId}`);
    await rm(dest, { recursive: true, force: true });
    await rename(source, dest);
  }

  /**
   * 启动恢复（spec §5.7/§9.5，v2 拆分）：① 清残留 .activating-* 临时目录 →
   * ② 逐个对账 syllabus-activate 的 started 事件（reconcileActivate；authoring
   * 事件跳过，skip-guard）→ ③ 孤儿 sweep：activation 无同身份 completed 事件的 rev 包
   * 一律隔离 → ④ 非阻塞完整性（runSyllabusIntegrity 结果不抛出）。单个事件/包失败不
   * 阻塞启动：保留 started / 留在原地，下次启动再试。
   */
  async startupRecovery(): Promise<{ reconciled: number; quarantined: string[] }> {
    const quarantined: string[] = [];
    // 先隔离事件日志末行半写（append 中途崩溃的截断残行 → sidecar 保留证据），再对账
    await this.deps.events.repairTruncatedTail().catch(() => {});
    for (const courseId of await this.deps.store.listCourseIds()) {
      await this.deps.store.cleanupTempDirs(courseId).catch(() => {});
    }
    let reconciled = 0;
    for (const event of await this.deps.events.startedEvents()) {
      if (event.action !== "syllabus-activate") continue; // authoring 事件由 AuthoringService 对账（skip-guard）
      try {
        await this.deps.lock.withLock(event.courseId, () => this.reconcileActivate(event));
        reconciled += 1;
      } catch {
        // 对账中收尾失败（IO 等）不阻塞启动；保留 started，下次启动再试
      }
    }
    for (const courseId of await this.deps.store.listCourseIds()) {
      // 单课状态损坏（如 current.json 不可解析）不阻塞整体启动：跳过该课，留在原地待下次/运维
      let pointer;
      try {
        pointer = await this.deps.store.readCurrentPointer(courseId);
      } catch {
        continue;
      }
      for (const revisionId of await this.deps.store.listRevisions(courseId)) {
        if (pointer.revisionNumber !== null && revisionId === `rev-${pointer.revisionNumber}`) continue;
        const manifest = await this.deps.store.readManifest(courseId, revisionId);
        if (manifest === null) continue;
        const completed = await this.deps.events.completedEvent(manifest.activation.key);
        const committed =
          completed !== null &&
          completed.action === "syllabus-activate" &&
          completed.id === manifest.activation.eventId && // 终态事件必须就是包内记录的那次 started（v2 评审闭合）
          completed.courseId === courseId &&
          completed.requestHash === manifest.activation.requestHash &&
          completed.targetSyllabusRevisionId === manifest.activation.targetSyllabusRevisionId;
        if (!committed) {
          try {
            await this.quarantineRevision(courseId, revisionId);
            quarantined.push(`${courseId}-${revisionId}`);
          } catch {
            // 移不动留到下次启动再清
          }
        }
      }
    }
    return { reconciled, quarantined };
  }

  /** S-A 完整性（spec §14.4）：每门课目录的指针 + rev-N 包最小校验（store.checkCourseIntegrity，不经 EventLog）。 */
  async runSyllabusIntegrity(): Promise<IntegrityResult> {
    const courses: IntegrityCourseResult[] = [];
    for (const courseId of await this.deps.store.listCourseIds()) {
      courses.push(await this.deps.store.checkCourseIntegrity(courseId));
    }
    return { courses };
  }
}
