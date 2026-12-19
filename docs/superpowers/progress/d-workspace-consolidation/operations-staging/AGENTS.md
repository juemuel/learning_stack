# Repository workspace

`D:/proj/learning_stack` is the only source workspace for this repository. Learning Studio source is `D:/proj/learning_stack/apps/learning-studio`; make product changes, run package commands, and generate builds there.

Historical C-drive attachments/worktrees are evidence/reference copies. Do not select them as a development directory, copy later changes back into them, or build/start Learning Studio from them. A chat attached to a historical C checkout must explicitly work in the D paths above. Keep the historical copies and existing data; do not delete them as part of workspace selection.

## Learning Studio commands

From `D:/proj/learning_stack/apps/learning-studio`:

- Install only when required by dependency changes: `pnpm install --frozen-lockfile`.
- Run tests: `pnpm test`; run a focused regression with `pnpm exec vitest run <test paths>`.
- Check types: `pnpm typecheck`.
- Build the package: `pnpm build`.

Use `D:/proj/learning_stack/scripts/start-learning-studio.ps1` for the existing CFA learning service. It builds D web assets by default and executes D's `scripts/start-cfa-learning.ts`, with D data, runtime and environment paths. `-CheckOnly` prints resolved paths without loading environment contents, building or starting the service. The default port is 4450 and AI timeout is 240000 ms.

Preserve `data/` as a read-only archive, `.learning-studio/` as the existing runtime, and the app's `.env` as local configuration. Do not print environment/credential contents. Do not delete or move old runtime records, published snapshots or legacy copies during consolidation.

Do not kill a process merely because it owns port 4450. For an authorized replacement, verify the exact process identity and that all relevant flow/job state is idle before stopping it. The normal launcher does not stop any existing process; a busy port is an error.

This file is a candidate for the repository root. If a root `AGENTS.md` exists at installation time, merge these workspace rules with its established instructions; do not overwrite it automatically.
