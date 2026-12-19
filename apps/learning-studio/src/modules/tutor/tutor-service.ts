import { randomUUID } from "node:crypto";
import type { AIGateway } from "../ai/ai-gateway.js";
import { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import { tutorRequestSchema, type TutorRequest, type TutorThreadDTO } from "../../shared/tutor-contracts.js";
import type { TutorContextResolver } from "./tutor-context.js";
import { buildTutorPrompt, parseTutorAnswer } from "./tutor-prompt.js";
import { tutorHash, tutorIdentitySchema, tutorThreadId, type TutorIdentity, type TutorStore, type TutorThread, type TutorTurn } from "./tutor-store.js";

export class TutorService {
  private readonly lock = new CourseLock();
  private readonly running = new Map<string, { turnId: string; controller: AbortController }>();
  constructor(private readonly deps: { store: TutorStore; resolver: Pick<TutorContextResolver, "resolve">; gateway: AIGateway | null }) {}
  get activeCount(): number { return this.running.size; }
  close(): void { for (const run of this.running.values()) run.controller.abort(); }

  private identity(sessionId: string, activityId: string, sourceId: string): TutorIdentity {
    const parsed = tutorIdentitySchema.safeParse({ sessionId, activityId, sourceId });
    if (!parsed.success) throw new AuthoringError(400, "INVALID_TUTOR_REQUEST", "助教请求的活动标识无效。");
    return parsed.data;
  }
  async get(sessionId: string, activityId: string, sourceId: string): Promise<TutorThreadDTO> {
    const identity = this.identity(sessionId, activityId, sourceId);
    await this.deps.resolver.resolve(sessionId, activityId, sourceId);
    return this.dto(await this.deps.store.read(identity) ?? this.empty(identity));
  }
  async submit(sessionId: string, activityId: string, input: TutorRequest, key: string): Promise<TutorThreadDTO> {
    const parsed = tutorRequestSchema.safeParse(input);
    if (!parsed.success || typeof key !== "string" || !key.trim() || key.length > 255) throw new AuthoringError(400, "INVALID_TUTOR_REQUEST", "请输入问题，并保持问题和引用在长度限制内。");
    const request = parsed.data;
    const identity = this.identity(sessionId, activityId, request.sourceId);
    const context = await this.deps.resolver.resolve(sessionId, activityId, request.sourceId);
    const threadId = tutorThreadId(identity);
    const allocation = await this.lock.withLock(threadId, async () => {
      const thread = await this.deps.store.read(identity) ?? this.empty(identity);
      const keyHash = tutorHash(key), requestHash = tutorHash(request);
      const existing = thread.operations.find(op => op.keyHash === keyHash);
      if (existing) {
        if (existing.requestHash !== requestHash) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
        return { thread, turn: null };
      }
      if (this.running.has(threadId)) throw new AuthoringError(409, "TUTOR_BUSY", "助教正在回答，请稍候。");
      if (!this.deps.gateway) throw new AuthoringError(503, "AI_UNAVAILABLE", "助教暂未连接 AI 服务，已保存的问答仍可回看。");
      if (thread.operations.length >= 1000) throw new AuthoringError(409, "TUTOR_LIMIT", "本活动问答已达到保存上限。");
      let turn: TutorTurn;
      if (request.kind === "retry") {
        const target = thread.turns.find(entry => entry.id === request.turnId);
        if (!target || target.status === "succeeded") throw new AuthoringError(409, "INVALID_TUTOR_REQUEST", "这条回答无需重试，请刷新问答。");
        turn = target;
        turn.status = "pending"; turn.error = null;
      } else {
        if (thread.turns.length >= 200) throw new AuthoringError(409, "TUTOR_LIMIT", "本活动问答已达到 200 轮保存上限。");
        const parent = request.kind === "question" ? null : thread.turns.find(entry => entry.id === request.replyToTurnId);
        if (request.kind !== "question" && (!parent || parent.status !== "succeeded" || thread.turns.at(-1)?.id !== parent.id)) {
          throw new AuthoringError(409, "INVALID_TUTOR_REQUEST", "请基于最新回答继续，或提出一个新问题。");
        }
        turn = { id: randomUUID(), kind: request.kind, parentTurnId: parent?.id ?? null,
          question: request.kind === "question" ? request.question : parent!.question,
          quote: request.kind === "question" ? request.quote || null : parent!.quote,
          level: !parent ? "hint" : request.kind === "example" ? parent.level : parent.level === "hint" ? "guide" : "explain",
          status: "pending", answer: null, error: null, createdAt: new Date().toISOString() };
        thread.turns.push(turn);
      }
      // A former pending record without a running provider is interrupted, never auto-replayed.
      for (const other of thread.turns) if (other.id !== turn.id && other.status === "pending") {
        other.status = "failed"; other.error = "上次请求已中断，结果未确认，请主动重试。";
      }
      thread.operations.push({ keyHash, requestHash, turnId: turn.id });
      await this.deps.store.save(thread);
      this.running.set(threadId, { turnId: turn.id, controller: new AbortController() });
      return { thread, turn };
    });
    if (!allocation.turn) return this.dto(allocation.thread);
    const turnId = allocation.turn.id;
    try {
      let answer: string | null = null;
      try {
        answer = parseTutorAnswer(await this.deps.gateway!.complete(buildTutorPrompt(context, allocation.turn, allocation.thread.turns),
          { signal: this.running.get(threadId)!.controller.signal }));
      } catch { /* Provider details may contain credentials or private text: only safe failure copy is saved. */ }
      return await this.lock.withLock(threadId, async () => {
        const thread = await this.deps.store.read(identity);
        const turn = thread?.turns.find(entry => entry.id === turnId);
        if (!thread || !turn) throw new AuthoringError(409, "RECOVERY_REQUIRED");
        turn.status = answer === null ? "failed" : "succeeded";
        turn.answer = answer;
        turn.error = answer === null ? "这次回答未完成，可以重试；已保存的问答仍在。" : null;
        await this.deps.store.save(thread);
        return this.dto(thread);
      });
    } finally { this.running.delete(threadId); }
  }
  private empty(identity: TutorIdentity): TutorThread { return { version: 1, identity, turns: [], operations: [] }; }
  private dto(thread: TutorThread): TutorThreadDTO {
    const active = this.running.get(tutorThreadId(thread.identity));
    return { activityId: thread.identity.activityId, sourceId: thread.identity.sourceId, available: this.deps.gateway !== null,
      turns: thread.turns.map(({ id, kind, question, quote, level, status, answer, error, createdAt }) => ({ id, kind, question, quote, level, answer, createdAt,
        status: status === "pending" && active?.turnId !== id ? "failed" : status,
        error: status === "pending" && active?.turnId !== id ? "上次请求已中断，结果未确认，请主动重试。" : error })) };
  }
}
