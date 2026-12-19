# Workbench archive backend

Status: reviewed design/plan implemented; targeted regressions and server TypeScript pass. Ready for independent implementation review. No deployment, running-service restart, browser interaction, real AI call or live-runtime mutation was performed.

Design and plan: `docs/superpowers/specs/2026-10-12-workbench-archive-design.md` and `docs/superpowers/plans/2026-10-12-workbench-archive-plan.md`, with parent-confirmed independent PASS. The clarified contract represents corrupt archive metadata as `archived:null, archivedAt:null` with a visible issue in all three archive scopes; it never treats corruption as an unarchived record.

## Exact source changes

Actual application: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`.

- `src/shared/workbench-library-contracts.ts`: optional `archived?:boolean|null` and `archivedAt?:string|null` retain legacy fixture compatibility; list input accepts `archive?:active|archived|all`; normal mutation response is `{flowId,archived:boolean,archivedAt:string|null}`.
- New `src/modules/prompts/workbench-archive-store.ts`: independent side-file store with strict flow-ID paths, strict versioned boolean/timestamp metadata, atomic writes through existing `atomicPromptWrite`, and a module-wide normalized-absolute-path queue for every read and mutation. Windows paths are case-folded for lock identity. This does not depend on per-instance `CourseLock` tails or expand to cross-process locking.
- New `src/modules/prompts/workbench-archive-service.ts`: strict body parsing and actual `PromptFlowStore.compact` identity/status check inside the metadata mutation operation. Queued/running flows reject with `409 FLOW_NOT_TERMINAL`; missing/corrupt original flows reject without creating orphan metadata. No-op operations still validate the true flow state.
- New `src/modules/prompts/workbench-archive-routes.ts`: `PUT /api/prompt-workbench/flows/:flowId/archive` delegates to the archive service; malformed inputs reject, successful responses contain only the three-field DTO, and unexpected write failure yields `503 ARCHIVE_WRITE_FAILED` instead of claiming success.
- `src/modules/prompts/workbench-library-service.ts`: constructs the archive service; every summary fully returns archive fields. Archive scope defaults to `active`, participates in cursor filter hash, and filters before pagination. Unknown metadata rows are visible in active/archived/all with an issue. Publication lookup and trusted course origin remain independent of archive scope.
- `src/modules/prompts/workbench-library-routes.ts`: validates the list scope and registers the independent PUT route through the existing server registration path. No server bootstrap change is needed.
- New `tests/prompts/workbench-archive.test.ts`.
- `tests/prompts/workbench-library.test.ts`: existing exact DTO-key assertion includes the two server-returned archive fields.

The only mutation destination is `prompt-workbench/library-archive/<flowId>.json`. Missing metadata means false/null without creating a file. A first archive records actual ISO time; repeating true retains its original timestamp and bytes. Restore writes false/null; repeated false is a no-op. Any unreadable/invalid metadata becomes null/null plus issue, and mutation fails closed with `ARCHIVE_RECOVERY_REQUIRED`; no repair is attempted.

Flow ledgers, snapshots, steps, raw responses, publication receipts, syllabus/adaptive packages, prompts, learning progress, and web source are neither rewritten nor moved by this feature. The archive side store is separate from the original flow directory.

## RED → GREEN evidence

- `red.log`: **12 failed / 12 total**, one new test file, 10.59 s, captured before product implementation. Missing summary fields, filtering/PUT behavior and archive service reject the expected new contracts.
- `green-initial.log`: **23/24 passed** across archive/library tests. The sole failure was the new publication/origin retention test using `flowInput()`'s example-only context, which correctly fails existing publisher trust requirements. The fixture was changed to the pre-existing `workbench-library.test.ts` trusted custom-seed pattern; publisher code and gates were untouched. The original failed log is preserved.
- `green.log`: **56/56 passed**, five files, 19.14 s. Runs archive, existing library, candidate publication, flow store and flow route regressions.
- `server-tsc.log`: `tsc -p tsconfig.server.json --noEmit` exited 0 with no diagnostics.

Commands used `D:/Dev/runtimes/node/current/node.exe` with the actual app's linked Vitest/TypeScript. Final regression command:

```text
vitest run tests/prompts/workbench-archive.test.ts tests/prompts/workbench-library.test.ts tests/prompts/workbench-candidate.test.ts tests/prompts/prompt-flow-store.test.ts tests/prompts/prompt-flow-routes.test.ts
```

The new tests verify: default active state and GET no writes; terminal archive/restore persistence across instances and idempotence; true timestamp retention; queued/running refusal including false no-ops; archive-before-pagination and scope-bound cursors; corrupt JSON/null/identity mismatch and unreadable directory/inconsistent timestamp states visible as unknown in every scope; missing/corrupt source flow rejection; actual shared coordination of a paused write, queued read and competing restore across normalized path/case variants; unchanged publication/origin; strict route body/path/scope; and failed metadata write with no source bytes changed and a successful subsequent same-target operation. Tree comparisons prove that archive/restore alter only the archive side file, and no new gateway calls occur.

These are targeted backend verification results, not a claim that the entire application suite was run. Frontend verification, combined integration review, deployment and the real UI archive/refresh/restore exercise remain parent-owned.

## Snapshots and handoff

`changed-files.txt` lists the eight exact source paths. Full `before/` and `after/` snapshots, `snapshot-manifest.json` with original presence/SHA-256 and staged-to-actual equality, and `changes.diff` preserve the implementation delta. Three archive modules and the new archive test were absent before. `git diff --no-index` exit 1 denotes expected differences; no Git metadata/commit was fabricated. `manifest.json`, `sync.mjs` and `implement.mjs` retain the explicit procedure.

No actual `.learning-studio/cfa-adaptive` runtime file was written by this task. Tests use isolated temporary fixture runtimes. The parent captured all 1,871 original runtime files before the later UI exercise and will perform the deployment/acceptance hash comparison. Archive reads and constructor calls have no mkdir or persistence side effects.

Remaining limits: coordination covers store instances within the current Node process, keyed by normalized absolute metadata path. It does not claim multi-process filesystem locking. Invalid metadata is visible but intentionally cannot be overwritten through the archive API. The frontend must handle null as unknown and disable unavailable operations according to the reviewed contract.
