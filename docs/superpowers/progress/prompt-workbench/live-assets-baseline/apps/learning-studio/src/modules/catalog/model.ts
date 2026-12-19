import type { ImportWarning, LearningStatus } from "../../shared/api-contracts.js";

export interface NormalizedVersion {
  id: string;
  title: string;
  status: LearningStatus;
  learnHtml?: string;
  summaryHtml?: string;
}

export interface NormalizedCourseState {
  title: string;
  status: LearningStatus;
  currentVersion: string | null;
  versions: NormalizedVersion[];
}

export interface NormalizedCourseStateResult {
  state: NormalizedCourseState | null;
  warnings: ImportWarning[];
}
