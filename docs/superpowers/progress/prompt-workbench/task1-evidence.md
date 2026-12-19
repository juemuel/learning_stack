# Task 1 implementation evidence

Plan: D:/proj/learning_stack/docs/superpowers/plans/2026-10-09-prompt-workbench-plan.md
Base: fixed original prompts from accepted 3653eb9b and development 0f432042 (approved docs subsequently committed by root).

- Actual RED: task1-red.log missing compiler; task1-behavior-red.log recordUse absent and multi-stage provenance missing; task1-outer-input-red.log caller input changed during contract outer retry; task1-operation-red.log nested operation IDs split; task1-direct-input-red.log direct Contract returned caller-mutated seed/identity.
- GREEN focused: task1-focused.log, 20 files / 252 tests passed (21 new compiler tests including 18 real committed request comparisons).
- Typecheck: task1-typecheck.log, both application and NodeNext server tsc passed.
- Diff check: task1-diffcheck.log, no errors after trimming extra EOF newline (Git CRLF warnings only).
- Full suite attempt: task1-full-suite.log, 117 files passed, 3 failed, 1 skipped; 1069 passed, 6 failed, 5 skipped. Four root-owned workbench HTTP tests are expected 404 until Task 2; two existing adaptive HTTP tests timed out under full-suite concurrency with GENERATION_FAILED. Both were rerun together unchanged: task1-http-regression.log, 2 files / 5 tests PASS. No claim of full-suite green.

Implementation: shared prompt-contracts.ts, modules/prompts/{adaptive-request-layouts,core-request-layouts,prompt-bundle,prompt-catalog,prompt-compiler,prompt-examples}.ts, defaults/{accepted,development}.json; generation/adaptive/syllabus/judge generator/factory/freeze seams; grounding; syllabus outer correction; server JSON module configuration. No web edits, AI network calls, formal runtime changes, starts or commits.

Baseline capture: original source files saved via git show under original/{accepted,development}; oracles rewrite only module paths to local trusted imports; capture-baselines.mts invokes real original generators with a capture-only gateway that throws immediately after receiving request, and real original adaptive pure builders. Product test fixture is tests/prompts/fixtures/committed-requests.json with source commits. No hand-adjusted reference output.

Rulings:
- Keep two small fixed adaptive request-layout implementations because approved baseProfile preserves the distinct accepted/development field layout. They contain only program data assembly and configuration key references, not human prompt text. Cost: data assembly changes must maintain both legacy baseline layouts.
- Accepted defaults omit development-only shared style/final-checklist parts instead of offering nonfunctional settings. Node catalog/example dependencies use selected snapshot; exact profile keys validated against the corresponding protected baseline. Cost: editor part lists must follow draft/active profile when restoring development.
- Existing frozen domain inputHash and output schema/gates/score/normalization are unchanged. Operation provenance is pre-call and shared for adaptive multi-call / outer correction / nested legacy outline operations. Default constructor source is development and noop persistence; production accepted manager injection belongs to Task 2.

Task 1 source is stable and stopped for independent review. Task 2 manager/store/API/server injection is intentionally not implemented yet.
