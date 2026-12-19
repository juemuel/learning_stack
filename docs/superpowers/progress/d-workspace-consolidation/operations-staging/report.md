# Fixed D launcher candidates

Status: candidates prepared under evidence staging; ready for independent review. No product, service, runtime, environment or root instructions were modified. Installing the launcher and running its actual package tests remain with the parent task.

## Candidate files and installation

`manifest.json` lists exact candidate-to-target mappings:

- `scripts/start-learning-studio.ps1` → repository `scripts/start-learning-studio.ps1`.
- `AGENTS.md` → repository root `AGENTS.md`, **only if absent**; otherwise merge without overwriting existing instructions.
- `tests/scripts/local-workspace-start.test.ts` → `apps/learning-studio/tests/scripts/local-workspace-start.test.ts`.
- `README-start.md` → append/merge the start section into the existing application README, preserving its contents.

The PowerShell entry derives the repository from its own `PSScriptRoot`, then strictly requires `D:/proj/learning_stack`. It rejects staged/copied/historical roots before source or environment loading. All app source, package, data, runtime, `.env`, tsx/Vite and web-entry paths derive from that D root. Node prefers `D:/Dev/runtimes/node/current/node.exe`, with only the requested `Get-Command node` binary fallback; source paths never fall back to C.

Parameters: validated port 1–65535 (default 4450), `SkipBuild` (default false), `CheckOnly`, and positive `AiTimeoutMs` (default 240000). CheckOnly outputs resolved paths and nonsecret options, then returns before file validation, environment modification/loading, Push-Location, build or service invocation. This permits path inspection even before the source migration is installed, without substituting an old entry.

Normal start requires D's actual package, `.env`, migrated `scripts/start-cfa-learning.ts`, local tsx/Vite tools and existing data/runtime directories. Missing files explicitly fail. It Pushes D's app directory, runs Vite build unless skipped, refuses to start after a nonzero build, checks D web assets, then executes the existing D start script through the absolute D tsx path. Data remains `D:/proj/learning_stack/data`, runtime `.learning-studio/cfa-adaptive`, course `cfa--level-1`, and environment `apps/learning-studio/.env`. The AI timeout process setting is restored and cwd Popped in `finally`. The launcher does not load or print environment contents itself, kill a process by port, delete old data, or alter the existing start script.

The root guidance fixes D as the sole source/build/test workspace, disallows reuse of historical C attachments for product work, preserves old copies/runtime/data, documents package commands and requires exact process/idle checks for an authorized replacement. The README candidate provides the full normal and CheckOnly invocation usable from arbitrary cwd.

## Verification

- `red.log`: standalone `node --test red-check-only.test.mjs` failed the expected positive CheckOnly requirement because the actual repository launcher is missing. The test invokes the future fixed D path from OS temp. This is a preserved feature-absence RED, not a claim that a staged copy is the installed launcher.
- `green-candidate.log`: standalone candidate checks **4/4 passed**. PowerShell parser reports no syntax errors without executing statements; executing the staged copy rejects its wrong repository root; ports 0 and 65536 reject at parameter binding. These checks never load `.env`, build, start a service or call AI.
- `test-syntax.log`: Node `--check` on the TypeScript test candidate exited 0. This is syntax validation, not installed Vitest execution.
- The actual five Windows Vitest cases remain to run after parent installation: default CheckOnly from OS temp returns every exact D path, explicit options parse without operations, both invalid ports reject, and a copy under OS temp rejects its noncanonical root. Before recursive cleanup, the test verifies the resolved fixture's parent equals resolved OS temp and its basename starts with `workspace-launcher-copy-`; other paths are refused.

The current D start source was absent when inspected; the candidate deliberately depends on its upcoming reviewed migration. No workaround selecting C was added. The prior C start script's existing CLI accepts data/runtime/course/env/port, and its dotenv loader preserves explicit process environment, which supports the launcher timeout option.

`before/targets.json` records target presence and hashes; existing README contents are preserved in `before/README-start.md`. `after/` contains full candidate snapshots and `snapshot-manifest.json` records SHA-256. These are proposal snapshots, not applied-product after evidence. Root should recheck target presence before installing AGENTS and recheck all candidate hashes before its review/deployment.
