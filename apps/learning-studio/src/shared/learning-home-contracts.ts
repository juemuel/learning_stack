import type { SanitizedQuestion } from "./question-judging.js";

export interface LearningHomeCourse {
  courseId: string;
  title: string;
  progress: { completed: number; total: number } | null;
  nextChapter: { blueprintId: string; title: string; ready: boolean } | null;
  review: { due: number; wrongAnswerOpen: number; mastered: number } | null;
}

export interface LearningHomeDTO {
  generatedAt: string;
  courses: LearningHomeCourse[];
  coursesUnavailable?: boolean;
  library?: { courses: Array<{ courseId: string; title: string }>; unavailable: boolean };
}

export interface MistakeArchiveEntry {
  itemId: string;
  sourceBlueprintId: string;
  sourceActivityId: string | null;
  status: "pending" | "needs-review" | "mastered";
  passStreak: number;
  nextReviewAt: string;
  createdAt: string;
  updatedAt: string;
  question: SanitizedQuestion | null;
  /** Stored sessions have no per-answer timestamp. This is explicitly session time. */
  history: Array<{ sessionStartedAt: string; result: "pass" | "gap-found" }>;
}

export interface MistakeArchiveDTO {
  courseId: string;
  entries: MistakeArchiveEntry[];
}
