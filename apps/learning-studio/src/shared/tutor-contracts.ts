import { z } from "zod";

export const tutorSourceIdSchema = z.string().regex(/^(?:snap|act-snap)-[0-9a-f]{16}$/);
const source = { sourceId: tutorSourceIdSchema };
export const tutorRequestSchema = z.discriminatedUnion("kind", [
  z.object({ ...source, kind: z.literal("question"), question: z.string().trim().min(1).max(1000), quote: z.string().trim().max(1200).optional() }).strict(),
  z.object({ ...source, kind: z.literal("next"), replyToTurnId: z.string().min(1).max(64) }).strict(),
  z.object({ ...source, kind: z.literal("example"), replyToTurnId: z.string().min(1).max(64) }).strict(),
  z.object({ ...source, kind: z.literal("retry"), turnId: z.string().min(1).max(64) }).strict()
]);
export type TutorRequest = z.infer<typeof tutorRequestSchema>;
export type TutorLevel = "hint" | "guide" | "explain";
export interface TutorTurnDTO {
  id: string;
  kind: "question" | "next" | "example";
  question: string;
  quote: string | null;
  level: TutorLevel;
  status: "pending" | "succeeded" | "failed";
  answer: string | null;
  error: string | null;
  createdAt: string;
}
export interface TutorThreadDTO {
  activityId: string;
  sourceId: string;
  available: boolean;
  turns: TutorTurnDTO[];
}
