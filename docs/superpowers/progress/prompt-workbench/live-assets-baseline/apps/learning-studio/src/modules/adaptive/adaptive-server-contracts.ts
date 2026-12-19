import type { LearningAttemptRecord } from "../../shared/learning-contracts.js";
/** Server-only frozen evidence. Never spread this record into a learning DTO. */
export interface EvidenceRecord {
  evidenceId: string;
  attemptId: string;
  sessionId: string;
  runId: string;
  activitySnapshotId: string;
  activityId: string;
  questionId: string;
  bindingId: string;
  answer: string | string[];
  result: LearningAttemptRecord["result"];
  feedback: string;
  judgedBy: "rule";
  submittedAt: string;
}

import { z } from "zod";
import { adaptiveJobIdSchema, adaptiveJobStatusSchema, activitySnapshotIdSchema, adaptiveHashSchema, evidenceIdSchema, runIdSchema, runIdentitySchema, adaptiveSessionIdSchema } from "../../shared/adaptive-contracts.js";
import type { ActivityContext, PlanContext } from "./adaptive-generator.js";
const localId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/).max(128);
export const evidenceRecordSchema = z.object({
  evidenceId: evidenceIdSchema, attemptId: z.string().regex(/^att-[0-9a-f]{16}$/), sessionId: adaptiveSessionIdSchema,
  runId: runIdSchema, activitySnapshotId: activitySnapshotIdSchema, activityId: localId, questionId: localId, bindingId: localId,
  answer: z.union([z.string().max(4000), z.array(localId).max(10)]), result: z.enum(["correct", "incorrect", "self-checked", "recalled"]),
  feedback: z.string().max(4000), judgedBy: z.literal("rule"), submittedAt: z.string().datetime()
}).strict();
export const adaptiveJobSchema = z.object({
  jobId: adaptiveJobIdSchema, identity: runIdentitySchema, runId: runIdSchema, kind: z.enum(["plan", "activity"]),
  slotId: localId.nullable(), inputHash: adaptiveHashSchema, status: adaptiveJobStatusSchema, attemptNo: z.number().int().min(1),
  candidateSnapshotId: activitySnapshotIdSchema.nullable(), candidatePlanId: z.string().regex(/^plan-[0-9a-f]{16}$/).nullable(),
  errorCode: z.string().nullable(), retryKeys: z.array(z.string().min(1).max(128)), createdAt: z.string().datetime()
}).strict();
export type AdaptiveJob = z.infer<typeof adaptiveJobSchema>;
export type FrozenJobInput = {
  kind: "plan"; context: PlanContext; prerequisiteRefs: string[];
} | {
  kind: "activity"; context: ActivityContext; prerequisiteRefs: string[];
};
