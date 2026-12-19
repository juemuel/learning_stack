import { describe, it, expect } from 'vitest';
import { normalizeContractEvidencePaths } from '../../src/modules/syllabus/contract-evidence-paths.js';

describe('contract evidence path adapter', () => {
 const contract = { progression: [{ stage: '入门' }], contentPolicy: { loadRules: [], requiredSections: ['讲解'] } };
 it('converts only a verified contract wrapper and records original path without mutating input', () => {
  const evidence = [{ rulePath: 'contract.contentPolicy.loadRules', source: 'ai-inferred' as const, note: '规则' }];
  const result = normalizeContractEvidencePaths(contract, evidence);
  expect(result.evidence[0].rulePath).toBe('contentPolicy.loadRules');
  expect(result.changes).toEqual([{ index: 0, from: 'contract.contentPolicy.loadRules', to: 'contentPolicy.loadRules', reason: 'verified-contract-prefix' }]);
  expect(evidence[0].rulePath).toBe('contract.contentPolicy.loadRules');
  expect(result.evidence[0].source).toBe('ai-inferred');
 });
 it('validates complete paths including array indices, not just the anchor', () => {
  const result = normalizeContractEvidencePaths(contract, ['contract.progression[0].stage', 'contract.progression[9].stage', 'contentPolicy.missing'].map(rulePath => ({rulePath, source: 'seed' as const, note: ''})));
  expect(result.evidence[0].rulePath).toBe('progression[0].stage');
  expect(result.evidence[1].rulePath).toBe('contract.progression[9].stage');
  expect(result.issues).toHaveLength(2);
 });
 it('does not guess missing parents, alternate wrappers, unsafe keys or malformed syntax', () => {
  const paths = ['loadRules', 'learningDesign.contentPolicy.loadRules', 'contract.contract.progression', 'contract.__proto__', 'contentPolicy..loadRules', 'progression[-1].stage', 'contract.contentPolicy.missing'];
  const result = normalizeContractEvidencePaths(contract, paths.map(rulePath => ({rulePath, source: 'seed' as const, note: ''})));
  expect(result.changes).toEqual([]);
  expect(result.issues).toHaveLength(paths.length);
  expect(result.evidence.map(e => e.rulePath)).toEqual(paths);
 });
 it('is idempotent and does not change valid relative paths', () => {
  const first = normalizeContractEvidencePaths(contract, [{rulePath: 'contract.progression', source:'seed', note:''}]);
  const second = normalizeContractEvidencePaths(contract, first.evidence);
  expect(second.changes).toEqual([]);
  expect(second.issues).toEqual([]);
 });
});