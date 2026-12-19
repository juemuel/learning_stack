# Workbench learning preview backend

Actual source: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. Old D application was not changed. No live service restart, AI requests, or Git operations were performed by this task.

## Boundaries

- Candidate reads actual successful `activity-final-gate` artifacts. Standalone/example/editor-start candidates remain preview-only. Only actual full custom user-seed course design+outline steps, or server-issued frozen approved course sources, qualify for publication.
- Source freeze preserves approved Contract, source revision identities, teaching norms and blueprint. Selected version becomes first in a derived outline; excluded earlier blueprint IDs are explicit. Optional author brief is included in actual generation PlanContext `previousSummaries`, explicitly labeled as authoring requirements rather than learning/mastery evidence. It never changes Contract.
- Source references are content-addressed immutable records. Source flow must use exact frozen start context, activity-plan start, first selected version and first slot, without caller-supplied seed history.
- Publish creates a new course. It never overwrites the source course. Candidate hash, key/request consistency, gates, first-slot/no-evidence constraints are checked before publication.

## Publication and recovery

Publisher has no generator dependency. It stages Contract, adaptive syllabus, run/session, succeeded plan/activity jobs and frozen inputs. It imports the first validated activity without ordinary AI bootstrap. Adaptive course directory is promoted first, and entire syllabus course directory is promoted last, so source listing/formal course visibility cannot observe incomplete course packages.

An independent immutable reservation/receipt is used, rather than fabricating an ordinary syllabus activation event. Startup candidate recovery runs before ordinary syllabus/adaptive recovery. Completed result is idempotent for the same key/request; different request using the same key is rejected. Formal job identity/input hashes are new import identities, while sidecar provenance retains original flow final step, prompt/transfer/execution hashes, all step input/output/request/response hashes, original context hash and explicit identity mapping.

Before final course promotion, verification requires a pristine session and one imported activity. After course promotion, recovery allows subsequent real learning progress and later activities while verifying the original imported snapshot, plan and input identity.

Legacy catalog courses without approved Contract+activated syllabus remain visible with an unavailable reason. Activated courses are deduplicated against catalog rows.

## Verification

TDD red behavior: two tests fail against stub implementation (`red-behavior.log`). Backend suite now covers candidate read/no formal mutation, trusted full course, publication idempotence/concurrency, stale hash/conflicting key, ten durable interruption boundaries, freezing approved sources/brief propagation, forged or altered context rejection before AI, strict HTTP input, legacy listing, second-version fork truncation, and real learning after visibility with restart recovery/no AI bootstrap. Offline recording gateway used throughout; these tests make no network requests.

Commands (run in actual source):

```powershell
& 'D:/Dev/runtimes/node/current/node.exe' node_modules/vitest/vitest.mjs run tests/prompts/workbench-candidate.test.ts
& 'D:/Dev/runtimes/node/current/node.exe' node_modules/vitest/vitest.mjs run tests/prompts/prompt-flow-service.test.ts tests/prompts/prompt-flow-routes.test.ts tests/prompts/prompt-flow-preflight.test.ts
& 'D:/Dev/runtimes/node/current/node.exe' node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit
```

Real browser/AI acceptance and independent code review remain root tasks. Test publication reservations are isolated temporary runtimes and never touch live courses.
