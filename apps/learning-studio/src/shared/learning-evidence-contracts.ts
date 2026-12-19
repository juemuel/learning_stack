import type { LearningAttemptRecord } from "./learning-contracts.js";

export interface LearningEvidenceItem {
  activityId: string;
  activityTitle: string;
  prompt: string;
  attemptCount: number;
  result: LearningAttemptRecord["result"];
  corrected: boolean;
}

/** Mainline checkpoint facts; correction is a subset of final correct results. */
export interface LearningEvidenceSummary {
  answeredCheckpoints: number;
  correctCheckpoints: number;
  correctedCheckpoints: number;
  needsPracticeCheckpoints: number;
  selfAssessedCheckpoints: number;
  items: LearningEvidenceItem[];
}
