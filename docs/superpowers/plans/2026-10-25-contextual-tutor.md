# Contextual Tutor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在当前活动中提供先提示、再逐步讲透、可保存和续问的助教。

**Architecture:** 独立 TutorContextResolver / TutorStore / TutorService / routes，复用现有网关。React 活动内按需展开面板，HTTP 只读恢复，POST 幂等调用。

**Tech Stack:** Existing TypeScript, Fastify, React, Zod, Vitest; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-10-25-contextual-tutor-design.md`

## Global Constraints

- Only source workspace: `D:/proj/learning_stack`; package commands in `apps/learning-studio`.
- Preserve original data/runtime/.env and existing dirty changes; do not print credentials.
- Tutor conversations are separate from progress, grading, evidence and review.
- New questions begin with hint; only explicit continuation increases depth.
- GET/恢复/轮询不调用 AI；仅显式 submit/retry 调用，复用现有配置网关。

## Review Focus

- Duplicate question IDs across adaptive sources must resolve to the precise snapshot.
- Network ambiguity, concurrent submissions and interrupted pending records must not duplicate AI calls.
- Hidden answers/feedback/Evidence and future activities must not enter the prompt.
- Switching activities during an async request must not display another activity's conversation.
- Corrupt thread files must be preserved with a controlled recovery error.

### Task 1: Fixed context and durable hint-first service

**Files:** Create shared/tutor-contracts.ts, modules/tutor/{tutor-context,tutor-store,tutor-service,tutor-prompt,tutor-routes}.ts and tests/tutor/*.test.ts; modify server/app.ts and shared/api-contracts.ts.

**Interfaces:** `TutorContextResolver.resolve(sessionId, activityId, sourceId): Promise<TutorContext>`; `TutorService.get(...) / submit(..., request, key): Promise<TutorThreadDTO>`; requests question / next / example / retry; DTO explicit safe fields only.

- [x] Write and observe failing tests for source binding, depth progression, read-only recovery, private-field exclusion, concurrency and retry.
- [x] Implement context resolver against verified LearningService/AdaptiveLearningService views, exact adaptive snapshot and access progress.
- [x] Implement schema-validated atomic storage, per-thread allocation lock, in-flight map, idempotency operations and interrupted-state presentation.
- [x] Register GET/POST with validated input, no-store and controlled errors; expose optional test gateway injection.
- [x] Run focused tutor tests, confirm pass. Preserve existing changes without staging or committing unrelated work.

### Task 2: Inline learner experience

**Files:** Create web/api/tutor-client.ts, web/components/ActivityTutor.tsx and tests/web/activity-tutor.test.tsx; modify VersionLearningPage.tsx and styles.css.

**Interfaces:** `ActivityTutor({sessionId, activityId, sourceId, children, client?})` wraps activity content, captures only selection inside the content, and lazy-loads history. `TutorClient.get/submit` mirrors Task 1.

- [x] Write and observe failing tests for lazy read, explicit first hint, continuation, errors/retry, reload history, source switch and pending read-only polling.
- [x] Implement accessible collapsible panel, quote field, question presets, stage labels, bounded history, retry and responsive styles.
- [x] Wrap current and expanded completed activities with exact source IDs; keep questions and completion unchanged.
- [x] Run focused UI and existing learning-page regressions; confirm pass.

### Task 3: Verification and formal handoff

**Files:** README and docs/superpowers/progress/2026-10-25-contextual-tutor.md; isolated QA fixture under scripts when needed.

- [x] Fresh independent review of the feature and source/privacy/concurrency behavior; fix important findings test-first.
- [x] Full Vitest using established `--testTimeout=15000 --maxWorkers=4`, then typecheck, build, diff check.
- [x] Browser check with isolated fixture: hint → guide → explanation, example, refresh, failure, original question and 390px layout.
- [x] Verify formal process identity/idle, update via prescribed D launcher when safe; hash original runtime files before/after and inspect real read-only pages.
- [x] Record results and deliver only formal URL plus reviewable document. No git commit/push or migration of original records.

