import { appendFile, mkdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";

/** Job 状态机（spec §9.1；MVP 无 cancelled）。 */
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "recovery-required";

/** 单次执行 attempt 的绑定记录（spec §9.1：attemptNo/eventId 每次执行新生成；eventId 在 started 事件写入后回填）。 */
export interface GenerationAttemptRecord {
  attemptNo: number;
  eventId: string | null;
  key: string;
  requestHash: string;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
}

/** Job 记录（jobs.jsonl 每行一个全量快照；同 jobId 以最后一行为准）。Job 级身份全生命周期稳定。 */
export interface GenerationJobRecord {
  jobId: string;
  courseId: string;
  syllabusRevisionId: string;
  blueprintId: string;
  status: JobStatus;
  attempts: GenerationAttemptRecord[];
  snapshotId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** retryable errorCode 集合（spec §9.1；SYLLABUS_CHANGED/RECOVERY_REQUIRED 显式不可重试）。 */
export const RETRYABLE_JOB_ERROR_CODES: ReadonlySet<string> = new Set([
  "AI_UNAVAILABLE",
  "SCHEMA_FAILED",
  "QUALITY_GATE_FAILED",
  "ID_CONFLICT"
]);

/** failed 且最后一次 attempt 的 errorCode 可重试 → 允许显式 retry（恢复原 Job，attemptNo+1）。 */
export function isJobRetryable(job: GenerationJobRecord): boolean {
  if (job.status !== "failed") return false;
  const last = job.attempts[job.attempts.length - 1];
  return last !== undefined && last.errorCode !== null && RETRYABLE_JOB_ERROR_CODES.has(last.errorCode);
}

/** 状态机合法迁移表（spec §9.1；recovery-required 与 succeeded 为终态）。 */
const TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  queued: ["running", "failed", "recovery-required"],
  running: ["succeeded", "failed", "recovery-required"],
  succeeded: [],
  failed: ["queued", "recovery-required"],
  "recovery-required": []
};

function findAttempt(job: GenerationJobRecord, attemptNo: number): GenerationAttemptRecord {
  const attempt = job.attempts.find((entry) => entry.attemptNo === attemptNo);
  if (attempt === undefined) throw new Error(`job ${job.jobId}: attempt not found: ${attemptNo}`);
  return attempt;
}

export interface CreateJobInput {
  jobId: string;
  courseId: string;
  syllabusRevisionId: string;
  blueprintId: string;
  /** attempt 1 的幂等键 = 原 generate 请求的 Idempotency-Key（retry 用自有键，spec §9.1）。 */
  key: string;
  requestHash: string;
}

/**
 * Generation Job 存储（spec §9.1/§14.2 `.learning-studio/authoring/jobs.jsonl`）：
 * append-only JSONL，每行 = Job 记录全量快照，同 jobId 以最后一行为准；
 * 「Job 记录先持久化（queued）再返回 202」由 create 的同步落盘语义保证。
 * 状态迁移严格按状态机校验，非法迁移抛错；末行半写跳过（append 崩溃截断），
 * 中部损坏抛错（fail-closed，与 EventLog.readAll 同款语义）。
 */
export class GenerationJobStore {
  constructor(readonly filePath: string) {}

  private async appendRecord(record: GenerationJobRecord): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await appendFile(this.filePath, JSON.stringify(record) + "\n", "utf8");
  }

  async readAll(): Promise<GenerationJobRecord[]> {
    let content: string;
    try {
      content = await readFile(this.filePath, "utf8");
    } catch {
      return [];
    }
    const lines = content.split("\n");
    const records = new Map<string, GenerationJobRecord>();
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index].trim();
      if (line === "") continue;
      try {
        const record = JSON.parse(line) as GenerationJobRecord;
        records.set(record.jobId, record); // 同 jobId 最后一行生效
      } catch {
        const isFinalChunk = lines.slice(index + 1).every((later) => later.trim() === "");
        if (isFinalChunk) break; // 末行半写（append 中途崩溃截断）→ 跳过
        throw new Error(`jobs.jsonl 中部损坏（第 ${index + 1} 行无法解析）：${this.filePath}`);
      }
    }
    return [...records.values()];
  }

  async listAll(): Promise<GenerationJobRecord[]> {
    return this.readAll();
  }

  async get(jobId: string): Promise<GenerationJobRecord | null> {
    const all = await this.readAll();
    return all.find((job) => job.jobId === jobId) ?? null;
  }

  /** 同业务身份的当前 Job（spec §9.5#8：不同 key 相同身份也只产生一个快照 → 服务层复用在途 Job）。 */
  async findByBusinessIdentity(
    courseId: string,
    syllabusRevisionId: string,
    blueprintId: string
  ): Promise<GenerationJobRecord | null> {
    const all = await this.readAll();
    const matching = all.filter(
      (job) => job.courseId === courseId && job.syllabusRevisionId === syllabusRevisionId && job.blueprintId === blueprintId
    );
    return matching[matching.length - 1] ?? null;
  }

  /** 创建 queued Job（attempt 1 绑定原 generate 键）。先落盘再 202 的存储底座。 */
  async create(input: CreateJobInput): Promise<GenerationJobRecord> {
    if ((await this.get(input.jobId)) !== null) {
      throw new Error(`job already exists: ${input.jobId}`);
    }
    const now = new Date().toISOString();
    const record: GenerationJobRecord = {
      jobId: input.jobId,
      courseId: input.courseId,
      syllabusRevisionId: input.syllabusRevisionId,
      blueprintId: input.blueprintId,
      status: "queued",
      attempts: [
        { attemptNo: 1, eventId: null, key: input.key, requestHash: input.requestHash, startedAt: null, finishedAt: null, errorCode: null }
      ],
      snapshotId: null,
      createdAt: now,
      updatedAt: now
    };
    await this.appendRecord(record);
    return record;
  }

  /** 通用迁移：校验当前状态合法后套用 mutation，追加新快照行。 */
  private async transition(
    jobId: string,
    to: JobStatus,
    mutate: (record: GenerationJobRecord) => void
  ): Promise<GenerationJobRecord> {
    const current = await this.get(jobId);
    if (current === null) throw new Error(`job not found: ${jobId}`);
    if (!TRANSITIONS[current.status].includes(to)) {
      throw new Error(`job ${jobId}: invalid transition ${current.status} -> ${to}`);
    }
    mutate(current);
    current.status = to;
    current.updatedAt = new Date().toISOString();
    await this.appendRecord(current);
    return current;
  }

  /** queued→running：回填该 attempt 的 eventId（EventLog started 事件标识）与 startedAt。 */
  async markRunning(jobId: string, options: { attemptNo: number; eventId: string }): Promise<GenerationJobRecord> {
    return this.transition(jobId, "running", (record) => {
      const attempt = findAttempt(record, options.attemptNo);
      attempt.eventId = options.eventId;
      attempt.startedAt = new Date().toISOString();
    });
  }

  /** running→succeeded：绑定快照（业务身份对应的唯一留存快照）。 */
  async markSucceeded(jobId: string, options: { attemptNo: number; snapshotId: string }): Promise<GenerationJobRecord> {
    return this.transition(jobId, "succeeded", (record) => {
      const attempt = findAttempt(record, options.attemptNo);
      attempt.finishedAt = new Date().toISOString();
      record.snapshotId = options.snapshotId;
    });
  }

  /** →failed：携带该 attempt 的结构化 errorCode（retryable 判定见 isJobRetryable）。 */
  async markFailed(jobId: string, options: { attemptNo: number; errorCode: string }): Promise<GenerationJobRecord> {
    return this.transition(jobId, "failed", (record) => {
      const attempt = findAttempt(record, options.attemptNo);
      attempt.finishedAt = new Date().toISOString();
      attempt.errorCode = options.errorCode;
    });
  }

  /** →recovery-required（终态）：对账无法安全恢复，拒绝 retry、绝不再次生成（spec §9.1）。 */
  async markRecoveryRequired(jobId: string, options: { attemptNo: number; errorCode?: string }): Promise<GenerationJobRecord> {
    return this.transition(jobId, "recovery-required", (record) => {
      const attempt = findAttempt(record, options.attemptNo);
      attempt.finishedAt = new Date().toISOString();
      attempt.errorCode = options.errorCode ?? "RECOVERY_REQUIRED";
    });
  }

  /**
   * 显式 retry（spec §9.1）：failed(retryable)→queued，追加 attemptNo+1 的新 attempt
   * （retry 请求自有 key、eventId 待 started 回填）；历史 attempt 保留不覆盖。
   * 非 retryable / 非法迁移抛错。
   */
  async requeue(jobId: string, options: { key: string; requestHash: string }): Promise<GenerationJobRecord> {
    const current = await this.get(jobId);
    if (current === null) throw new Error(`job not found: ${jobId}`);
    if (current.status !== "failed") {
      throw new Error(`job ${jobId}: invalid transition ${current.status} -> queued`);
    }
    if (!isJobRetryable(current)) {
      throw new Error(`job ${jobId}: not retryable (errorCode=${current.attempts[current.attempts.length - 1]?.errorCode ?? "none"})`);
    }
    return this.transition(jobId, "queued", (record) => {
      const last = record.attempts[record.attempts.length - 1];
      record.attempts.push({
        attemptNo: last.attemptNo + 1,
        eventId: null,
        key: options.key,
        requestHash: options.requestHash,
        startedAt: null,
        finishedAt: null,
        errorCode: null
      });
    });
  }
}

/** 供 SB-6 服务层生成 jobId（不透明、路径安全；与 S-A id 属性同款）。 */
export function newJobId(): string {
  return `job-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

