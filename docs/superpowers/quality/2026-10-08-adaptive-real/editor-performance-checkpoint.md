# Performance diagnosis checkpoint at 417d354e

No production or original test changes were made. Parent's full-suite failures were timing failures in fake ProtocolProvider paths, which do not consume editor prompts. This investigation does not identify prompt reordering or any single external process as their cause.

Original runs on the same environment:

- `pnpm test -- tests/acceptance/adaptive-activity-learning.test.ts -t 'V2 protocol' --maxWorkers=1`: 1 passed / 1 skipped; test time 4.80s; duration 7.24s.
- `pnpm test -- tests/acceptance/adaptive-activity-learning.test.ts --maxWorkers=1 --reporter=verbose`: 2 passed; first 3054ms, V2 4712ms; duration 10.34s.
- `pnpm test -- tests/web/adaptive-http-pages.test.tsx --maxWorkers=1 --reporter=verbose`: 3 passed / 1 failed. Main 7781ms, progress fault 3701ms, review fault 4446ms, next-run fault 14573ms. Failure was finding archived text after continue; DOM still had the pending-completion button disabled. This run did not reproduce the original main-flow failure.

Two disposable test/fixture copies instrumented request and filesystem duration without changing assertions or timeouts; both were removed afterward. The request-timing V2 copy failed its 5000ms budget. Similar GET requests ranged from 15–38ms to 299ms, a correct attempt took 1190ms while another took 335ms. Teardown close took 1–2ms and directory removal 19–26ms in that run. With fs wrappers a second run failed the 5000ms test and 10000ms cleanup hook; by test deadline it observed readdir 3397 calls / 1600ms summed, readFile 1796 / 2064ms, writeFile 129 / 692ms, rename 118 / 353ms. Maximum individual operation was under 73ms. Summed concurrent durations are not wall-clock attribution; wrapper overhead means these values cannot be equated to the untouched run.

Read-only source inspection found AdaptiveStore locateRun/readSession/readJob paths repeatedly traversing runDirs; this explains substantial small-IO work. It does not establish a correctness defect or justify adding a cache without its own design. Slow request completion can race the existing 1s page waits and multi-scenario 5s test. Cleanup hooks may also wait for requests still running after a test deadline. These remain diagnosis candidates rather than a proved single cause.

Read-only identity check showed active node PID 40808 belonged to `D:/proj/build-alpha/.../expo/bin/cli start`, another project. Its CPU rose 2.34375s over a 3s window on 24 logical processors; this alone is not evidence of host-wide saturation. It was not stopped or modified. Existing real sample services were untouched. No timeout, assertion, production behavior or host setting was relaxed. Raw timing output remains local TEMP/adaptive-timing-fs.log; no credentials were logged.
