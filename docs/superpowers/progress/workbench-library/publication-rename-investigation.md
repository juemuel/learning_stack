# Publication directory rename: read-only investigation

Result: the publication recovered through one explicit UI confirmation using the same request. No product change, manual filesystem move, receipt edit or repeated publish was performed by this diagnostic task. The original `EPERM` cause is **unknown**; the observed failure was transient, but no handle holder or permission/sandbox denial was established.

## Failure and first observation

Source flow: `flow-296e7ed7-758f-464c-9767-30c0e45ed00c`; title: `工作台验收 · CFA TVM渐进检查点`; derived course: `wcb98d2e1941a6ddf9`. The UI captured `PUBLICATION_STATUS_UNKNOWN` after a Windows `EPERM` directory rename from:

```text
D:/proj/learning_stack/.learning-studio/cfa-adaptive/prompt-workbench/candidates/staging/b98d2e1941a6ddf9394e1cba245cebd1486cc6803a8fec101a43eb80f23eba29/syllabus/wcb98d2e1941a6ddf9
```

to:

```text
D:/proj/learning_stack/.learning-studio/cfa-adaptive/syllabus/wcb98d2e1941a6ddf9
```

The first read-only directory inventory showed that the adaptive package had already moved to its final course directory, while the complete syllabus package remained staged. Its eight files were `course.json`, `current.json`, `workbench-provenance.json`, `rev-1/content.json`, `rev-1/manifest.json`, `contract/current.json`, `contract/rev-1/content.json`, and `contract/rev-1/manifest.json`. Their write times were around 03:13:29 local time. The parent separately confirmed that the formal syllabus target did not yet exist and GET publications showed one pending receipt with no issues.

The parent preserved the original UI error and pending state as `amount-publication-unknown.txt` and `amount-publications-before-recovery.json`.

## Code trace and cause limits

Actual source: `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/workbench-candidate-publisher.ts`.

- `resume` creates and validates the staged immutable syllabus/contract and adaptive packages. It first promotes the adaptive course directory, verifies it, then promotes the syllabus course directory. The observed state matches failure at the second promotion, after successful adaptive promotion.
- Both directory promotions use a direct, one-shot `fs.rename` (`workbench-candidate-publisher.ts:38–39`). An exception is surfaced by `resumeForRequest` as `503 PUBLICATION_STATUS_UNKNOWN`, retaining the pending reservation rather than fabricating success.
- An existing same-request reservation is resumed instead of reserving a new course. On recovery, the already promoted adaptive package is verified; the staged syllabus package can be promoted, then `verifyPublished` checks the entire formal publication before receipt completion.
- Other package writers use `renameWithRetry` from `authoring/fs-utils.ts`, whose comments describe transient Windows access/handle behavior. The workbench publisher currently does not use that helper. This is an implementation difference, not proof of which operating-system actor caused this incident.

Read-only ACL inspection found `Modify` access on the formal syllabus parent and final adaptive directory for sandbox-related groups and authenticated users. There was no observed deny entry or read-only/reparse attribute on those inspected directories. This **does not** prove the service token had every necessary permission at the failed instant. The staged syllabus directory disappeared during the later ACL check because the parent's recovery had completed, so its earlier ACL was not captured.

PID 54300 was still the Node executable `D:/Dev/runtimes/node/current/node.exe` with start time 02:59:28 local; this task did not restart it. An attempted non-escalated WMI process query was denied, which only limits process-query evidence and does not establish filesystem denial. No `handle.exe`/`handle64.exe` command was available. The task did not inspect environment/secret values or attempt privileged handle capture.

Thus: target-exists collision and persistent deterministic promotion failure are not supported by the observed recovery. The same process could complete the same promotion request shortly afterward, without changing paths, IDs, payload or product code. A transient Windows handle/access condition is plausible; attribution to Defender, an indexer, ACLs or sandboxing would be speculative.

## Confirmed recovery and final verification

The parent performed exactly one UI action, `确认本次发布结果（同一请求）`, after checking the complete staged package and absent target. It succeeded; `amount-publication-recovery.txt` preserves that UI evidence. This diagnostic agent never called publish/resume/startup recovery and never moved or deleted a runtime path.

`publication-rename-investigation.mts` imports the actual store and the explicitly read-only `readPublished` verifier. It only reads the exact receipt and formal packages, then writes new evidence files under D progress. The run exited 0 at 03:15:17 local and confirms:

- The receipt hash and frozen candidate payload hash are valid; `state` is `completed`.
- The receipt result equals the read-only verifier's result.
- Formal syllabus and adaptive course directories both exist; their staging course directories no longer exist.
- The full publication verifier accepts contract/current/revision consistency, complete four-field payload, plan/input/job/reference chain and provenance. It permits legitimate later learning progress.
- Receipt bytes are unchanged before/after the diagnostic inspection.

Verified result:

```text
courseId: wcb98d2e1941a6ddf9
syllabusRevisionId: syl-b98d2e1941a6ddf9
blueprintId: v2
runId: run-462be1ca59074907
activitySnapshotId: act-snap-915d4c081ce6e9d7
courseUrl: /learn/courses/wcb98d2e1941a6ddf9
```

Structured evidence: `publication-rename-investigation.json`; exact execution output: `publication-rename-investigation.log`. No AI, browser operation or runtime write was made by this agent.

## Minimal recommendation

No immediate product repair is required to complete this publication: the existing same-request recovery path succeeded and final immutable verification passes. Preserve the initial unknown state and the recovery trail; do not rewrite the failed attempt or change its key. If directory-promotion `EPERM` recurs, capture the precise path, destination presence, operation timing and available Windows handle/access evidence at the instant before attributing the cause. A narrowly bounded promotion retry using the existing directory helper could be evaluated separately with isolated deterministic regressions, while preserving target-conflict protection and final full verification; this investigation does not authorize or implement that change.
