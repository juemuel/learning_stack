import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { AuthoringError } from "../authoring/errors.js";
import { atomicWriteJson } from "../authoring/fs-utils.js";

export const tutorIdentitySchema = z.object({ sessionId: z.string().regex(/^sess-[0-9a-f]{16}$/), activityId: z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/),
  sourceId: z.string().regex(/^(?:snap|act-snap)-[0-9a-f]{16}$/) }).strict();
export type TutorIdentity = z.infer<typeof tutorIdentitySchema>;
const turnSchema = z.object({ id: z.string().uuid(), kind: z.enum(["question", "next", "example"]), parentTurnId: z.string().uuid().nullable(),
  question: z.string().min(1).max(1000), quote: z.string().max(1200).nullable(), level: z.enum(["hint", "guide", "explain"]),
  status: z.enum(["pending", "succeeded", "failed"]), answer: z.string().min(1).max(6000).nullable(), error: z.string().max(300).nullable(), createdAt: z.string().datetime() }).strict();
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const threadSchema = z.object({ version: z.literal(1), identity: tutorIdentitySchema, turns: z.array(turnSchema).max(200),
  operations: z.array(z.object({ keyHash: hash, requestHash: hash, turnId: z.string().uuid() }).strict()).max(1000) }).strict().superRefine((thread, ctx) => {
    const ids = new Set(thread.turns.map(turn => turn.id));
    if (ids.size !== thread.turns.length || new Set(thread.operations.map(op => op.keyHash)).size !== thread.operations.length
      || thread.operations.some(op => !ids.has(op.turnId)) || thread.turns.some(turn => (turn.status === "succeeded") !== (turn.answer !== null)
        || (turn.parentTurnId !== null && !ids.has(turn.parentTurnId)))) ctx.addIssue({ code: "custom", message: "inconsistent tutor thread" });
  });
export type TutorThread = z.infer<typeof threadSchema>;
export type TutorTurn = TutorThread["turns"][number];
export function tutorHash(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
export function tutorThreadId(identity: TutorIdentity): string { return tutorHash(tutorIdentitySchema.parse(identity)); }

export class TutorStore {
  constructor(readonly root: string) {}
  async read(identity: TutorIdentity): Promise<TutorThread | null> {
    const path = join(this.root, `${tutorThreadId(identity)}.json`);
    let raw: string;
    try { raw = await readFile(path, "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
    try {
      const thread = threadSchema.parse(JSON.parse(raw));
      if (tutorThreadId(thread.identity) !== tutorThreadId(identity)) throw new Error("identity mismatch");
      return thread;
    } catch { throw new AuthoringError(409, "RECOVERY_REQUIRED", "助教记录暂时无法读取，已保留原记录。"); }
  }
  async save(thread: TutorThread): Promise<void> {
    const parsed = threadSchema.parse(thread);
    await mkdir(this.root, { recursive: true });
    await atomicWriteJson(join(this.root, `${tutorThreadId(parsed.identity)}.json`), parsed);
  }
}
