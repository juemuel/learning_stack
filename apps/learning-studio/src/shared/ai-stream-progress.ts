import {z} from 'zod';
export const aiStreamProgressSchema=z.object({
 startedAt:z.string().datetime(),firstByteAt:z.string().datetime().nullable(),lastDataAt:z.string().datetime().nullable(),doneAt:z.string().datetime().nullable(),
 bytesReceived:z.number().int().nonnegative(),contentCharacters:z.number().int().nonnegative(),reasoningCharacters:z.number().int().nonnegative(),finishReason:z.string().nullable()
}).strict();
export type AIStreamProgress=z.infer<typeof aiStreamProgressSchema>;
