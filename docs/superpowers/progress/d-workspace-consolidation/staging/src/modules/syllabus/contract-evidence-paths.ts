import type { ContractEvidence } from '../../shared/syllabus-contracts.js';

export interface EvidencePathChange { index: number; from: string; to: string; reason: 'verified-contract-prefix'; }

/** Only own fields and explicit non-negative array indices; no fuzzy matching. */
export function contractPathExists(contract: unknown, path: string): boolean {
 if (!/^[A-Za-z_][A-Za-z0-9_]*(?:(?:\.[A-Za-z_][A-Za-z0-9_]*)|(?:\[(?:0|[1-9][0-9]*)\]))*$/.test(path)) return false;
 const parts = path.match(/[A-Za-z_][A-Za-z0-9_]*|\[(?:0|[1-9][0-9]*)\]/g)!;
 let value: unknown = contract;
 for (const part of parts) {
  if (['__proto__', 'prototype', 'constructor'].includes(part)) return false;
  const index = part.startsWith('[');
  if (index !== Array.isArray(value)) return false;
  const key = index ? part.slice(1, -1) : part;
  if (value === null || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, key)) return false;
  value = (value as Record<string, unknown>)[key];
 }
 return true;
}

export function normalizeContractEvidencePaths(contract: unknown, evidence: ContractEvidence[]): { evidence: ContractEvidence[]; changes: EvidencePathChange[]; issues: string[] } {
 const changes: EvidencePathChange[] = [], issues: string[] = [];
 const normalized = evidence.map((entry, index) => {
  const candidate = entry.rulePath.startsWith('contract.') ? entry.rulePath.slice('contract.'.length) : entry.rulePath;
  if (!contractPathExists(contract, candidate)) {
   issues.push(`evidence.rulePath 无法确认真实字段路径（${entry.rulePath}）：未自动转换`);
   return { ...entry };
  }
  if (candidate !== entry.rulePath) changes.push({ index, from: entry.rulePath, to: candidate, reason: 'verified-contract-prefix' });
  return { ...entry, rulePath: candidate };
 });
 return { evidence: normalized, changes, issues };
}