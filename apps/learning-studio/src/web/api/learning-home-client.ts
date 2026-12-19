import type { LearningHomeDTO, MistakeArchiveDTO } from "../../shared/learning-home-contracts.js";

export interface LearningHomeClient {
  home(): Promise<LearningHomeDTO>;
  mistakes(courseId: string): Promise<MistakeArchiveDTO>;
}

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error(`读取失败（HTTP ${response.status}）`);
  return await response.json() as T;
}

export function createLearningHomeClient(): LearningHomeClient {
  return {
    home: () => read("/api/learning/home"),
    mistakes: courseId => read(`/api/review/courses/${encodeURIComponent(courseId)}/mistakes`)
  };
}
