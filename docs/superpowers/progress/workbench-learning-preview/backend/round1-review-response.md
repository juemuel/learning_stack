# Backend review Round 1

Both blocking findings were accepted and fixed in the actual C worktree.

1. Unknown publication outcome: unexpected route failures return HTTP 500. Once a durable publication reservation exists, all resume failures—including business-shaped verification errors—return HTTP 503 `PUBLICATION_STATUS_UNKNOWN`. Expected rejections before allocation retain 4xx. The user must retry the same publication key, because a course may already be visible. Real Fastify HTTP regression injects a crash after course promotion, checks 503, retries the same key, obtains 200 and verifies exactly one formal course.

2. Complete imported-target verification: shared helpers construct expected Contract, syllabus, PlanContext and provenance. Verification compares complete Contract/syllabus contents and target identities; complete plan with imported input hash; activity, questions, coverage and teaching summary; immutable first activity reference, snapshot metadata, succeeded plan/activity jobs and exact frozen input/hash chains; full original flow hash provenance and identity mapping. Visible-course recovery still allows genuine later learning progress and later activities. Before course visibility, sessions must remain pristine.

Tests include independently valid modified syllabus and Contract contents with matching recomputed package SHA, a valid but different plan title, snapshot summary and original prompt provenance. Each pending visible target is rejected as an uncertain 503 rather than accepted or converted into a new course.

Scope: publisher/routes plus backend tests. No frontend changes, live restarts or AI requests. Before/after snapshots and `round1.diff` are alongside this report; test/tsc logs are `round1-tests.log` and `round1-tsc.log`.
