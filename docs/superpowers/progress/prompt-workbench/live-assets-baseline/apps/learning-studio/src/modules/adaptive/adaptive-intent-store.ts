import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { adaptiveAttemptRecordSchema, adaptiveHashSchema, adaptiveSessionIdSchema, completionArchiveSchema, contentSourceSchema, intentIdSchema, runIdSchema } from "../../shared/adaptive-contracts.js";
import { AuthoringError } from "../authoring/errors.js";
import { renameWithRetry } from "../authoring/fs-utils.js";
import { evidenceRecordSchema } from "./adaptive-server-contracts.js";
import type { AdaptiveStore } from "./adaptive-store.js";

export const attemptPhaseSchema = z.enum(["prepared", "evidence", "attempt", "progress", "committed", "scheduled"]);
export type AttemptPhase = z.infer<typeof attemptPhaseSchema>;
const attemptOutcomeSchema = z.object({ result: z.enum(["correct", "incorrect", "self-checked", "recalled"]), feedback: z.string().max(4000), activityCompleted: z.boolean(), judgedBy: z.literal("rule") }).strict();
const readOutcomeSchema = z.object({ activityId: z.string(), completed: z.literal(true) }).strict();
export const attemptIntentSchema = z.object({
  intentId: intentIdSchema, sessionId: adaptiveSessionIdSchema, runId: runIdSchema,
  key: z.string().min(1).max(255), requestHash: adaptiveHashSchema,
  source: contentSourceSchema,
  operation: z.enum(["attempt", "content-read"]), activityId: z.string().min(1).max(128),
  evidence: evidenceRecordSchema.nullable(), attempt: adaptiveAttemptRecordSchema.nullable(),
  outcome: z.union([attemptOutcomeSchema, readOutcomeSchema]), phase: attemptPhaseSchema,
  createdAt: z.string().datetime()
}).strict().superRefine((intent, context) => {
  if (intent.source.kind !== "activity-snapshot" || intent.source.runId !== intent.runId) context.addIssue({ code: "custom", message: "intent source mismatch" });
  if (intent.operation === "attempt" && (!intent.evidence || !intent.attempt || !("result" in intent.outcome))) context.addIssue({ code: "custom", message: "attempt facts missing" });
  if (intent.operation === "content-read" && (intent.evidence || intent.attempt || !("completed" in intent.outcome))) context.addIssue({ code: "custom", message: "reading cannot create mastery facts" });
});
export type AttemptIntent = z.infer<typeof attemptIntentSchema>;
export const completionPhaseSchema = z.enum(["prepared", "archive", "session", "run", "progress", "marker", "review", "next-run", "committed", "scheduled"]);
export type CompletionPhase = z.infer<typeof completionPhaseSchema>;
export const completionIntentSchema = z.object({
  intentId: intentIdSchema, sessionId: adaptiveSessionIdSchema, runId: runIdSchema,
  key: z.string().min(1).max(255), requestHash: adaptiveHashSchema,
  archive: completionArchiveSchema, nextBlueprintId: z.string().nullable(), nextRunId: runIdSchema.nullable(),
  reviewCompleted: z.boolean().optional(),
  phase: completionPhaseSchema, createdAt: z.string().datetime()
}).strict();
export type CompletionIntent = z.infer<typeof completionIntentSchema>;

/** Durable server-only facts. Every mutation is serialized by the caller's course lock. */
export class AdaptiveIntentStore {
  constructor(readonly store: AdaptiveStore) {}
  private async directory(sessionId: string, kind: "attempt" | "completion") {
    adaptiveSessionIdSchema.parse(sessionId);
    const session = await this.store.readSession(sessionId);
    if (!session) throw new AuthoringError(404, "SESSION_NOT_FOUND");
    return join(this.store.adaptiveRoot, session.courseId, session.syllabusRevisionId, session.blueprintId, session.runId, "intents", kind);
  }
  private async records(sessionId: string, kind: "attempt" | "completion"): Promise<Array<AttemptIntent | CompletionIntent>> {
    const directory = await this.directory(sessionId, kind);
    let files: string[];
    try { files = await readdir(directory); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    const schema = kind === "attempt" ? attemptIntentSchema : completionIntentSchema;
    const session = (await this.store.readSession(sessionId))!;
    const records: Array<AttemptIntent | CompletionIntent> = [];
    for (const file of files.sort()) {
      if (!file.endsWith(".json") || !intentIdSchema.safeParse(file.slice(0, -5)).success) continue;
      const record = schema.parse(JSON.parse(await readFile(join(directory, file), "utf8")));
      if (record.intentId + ".json" !== file || record.sessionId !== sessionId || record.runId !== session.runId) throw new AuthoringError(409, "RECOVERY_REQUIRED");
      records.push(record);
    }
    return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  private async write(record: AttemptIntent | CompletionIntent, kind: "attempt" | "completion") {
    const parsed = (kind === "attempt" ? attemptIntentSchema : completionIntentSchema).parse(record);
    const session = (await this.store.readSession(parsed.sessionId))!;
    if (!session || session.runId !== parsed.runId) throw new AuthoringError(409, "RECOVERY_REQUIRED");
    const directory = await this.directory(parsed.sessionId, kind);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const file = join(directory, parsed.intentId + ".json"), temporary = file + "." + randomUUID() + ".tmp";
    await writeFile(temporary, JSON.stringify(parsed, null, 2), { mode: 0o600 });
    try { await renameWithRetry(temporary, file); }
    catch (error) { await rm(temporary, { force: true }); throw error; }
  }
  async writeAttemptIntent(intent: AttemptIntent): Promise<void> {
    const existing = await this.readAttemptByKey(intent.sessionId, intent.key);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(intent)) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
      return;
    }
    await this.write(intent, "attempt");
  }
  async readAttemptByKey(sessionId: string, key: string): Promise<AttemptIntent | null> {
    return (await this.records(sessionId, "attempt") as AttemptIntent[]).find(intent => intent.key === key) ?? null;
  }
  async listPendingAttemptIntents(sessionId?: string): Promise<AttemptIntent[]> {
    const sessions = sessionId ? [sessionId] : (await this.store.listRuns()).map(run => run.sessionId);
    return (await Promise.all(sessions.map(id => this.records(id, "attempt")))).flat().filter(intent => intent.phase !== "scheduled") as AttemptIntent[];
  }
  async saveAttemptPhase(intent: AttemptIntent, phase: AttemptPhase): Promise<void> { await this.write({ ...intent, phase }, "attempt"); intent.phase = phase; }
  async writeCompletionIntent(intent: CompletionIntent): Promise<void> {
    const existing = await this.readCompletionByKey(intent.sessionId, intent.key);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(intent)) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
      return;
    }
    await this.write(intent, "completion");
  }
  async readCompletionByKey(sessionId: string, key: string): Promise<CompletionIntent | null> {
    return (await this.records(sessionId, "completion") as CompletionIntent[]).find(intent => intent.key === key) ?? null;
  }
  async listPendingCompletionIntents(sessionId?: string): Promise<CompletionIntent[]> {
    const sessions = sessionId ? [sessionId] : (await this.store.listRuns()).map(run => run.sessionId);
    return (await Promise.all(sessions.map(id => this.records(id, "completion")))).flat().filter(intent => intent.phase !== "scheduled") as CompletionIntent[];
  }
  async saveCompletionPhase(intent: CompletionIntent, phase: CompletionPhase): Promise<void> { await this.write({ ...intent, phase }, "completion"); intent.phase = phase; }
}
