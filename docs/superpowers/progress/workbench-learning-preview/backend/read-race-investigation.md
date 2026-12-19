# Isolated FLOW_NOT_FOUND investigation

Root's combined run recorded one failure: `course-promoted` case failed inside `full → waitForFlow → PromptFlowStore.read`, before candidate publishing or the publication fault seam. `optionalFlowJson(run.json)` yielded null, which in this helper can happen only on `ENOENT`. This is a missing-file observation; it is not a checksum-validation failure.

Source investigation:

- `PromptFlowService.start` awaits store reservation before returning. Reservation publishes immutable snapshot, writes `run.json`, and only then returns/starts executor.
- `atomicPromptWrite` writes a fresh same-directory UUID temporary file and calls `renameWithRetry(temp, target)`. It does not unlink or move aside the existing target.
- `renameWithRetry` performs `fs.rename`, with bounded retries for Windows EPERM/EACCES/EBUSY/ENOTEMPTY; it does not delete targets.
- No flow-store operation deletes `run.json`. Immutable flow helper cleanup only deletes its own temporary file.

Independent rechecks with unchanged product source:

1. The failing single case: PASS (1 test; 22 skipped), `read-race-single.log`.
2. Whole candidate file: PASS (23 tests), `read-race-full-1.log`.
3. Root's same candidate+flow-service+flow-routes combination: PASS (26 tests), `read-race-combined.log`.
4. Native Windows diagnostic using the same rename/retry algorithm and fresh isolated temporary files: 3,000 successful replacements, 18,831 parallel JSON reads, zero read or write errors (`rename-read-diagnostic-yield.json`). An extreme continuously open reader variant exhausted existing EPERM writer retries on the first replacement; it still observed no missing/invalid reads (`rename-read-diagnostic.json`). This distinct lock contention does not establish the cause of root's ENOENT.

Conclusion: the original one-time missing-file read remains recorded, but was not reproduced. There is currently no evidence supporting a specific rename atomicity defect or a safe product fix. No source changes, retry additions or checksum relaxations were made. Do not call the original failure solved; subsequent confirmations are passing. If it recurs, capture the actual failing runtime path, the corresponding run/temp file presence and writer operation/error at that instant before designing a narrow fix.
