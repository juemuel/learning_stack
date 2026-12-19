# Unified Prompt Workbench Implementation Plan

> **For agentic workers:** Use the existing single frontend implementer for this coupled task, then an independent reviewer. Keep source ownership exclusive; root owns native acceptance and local publication. User explicitly authorized subagent review and autonomous execution.

**Goal:** One business canvas with a low-density toolbar and node-side inputs/outputs, prompt editing and independent testing.

**Architecture:** Retain the Page's prompt workspace and trial controllers and the FlowRunPanel's flow/transfer controllers. Connect them through explicit selection callbacks and render slots; no DOM portals or shared hidden state. Business projection and all backend contracts remain unchanged.

**Tech Stack:** Existing React/TypeScript, native controls/dialog, Vitest/testing-library, Vite; no added dependencies.

**Spec:** ../specs/2026-10-11-prompt-workbench-unified.md (design-review.md PASS).

## Constraints and review focus

- Frontend-only, source C worktree baseline43b759ff; D evidence prompt-workbench-unified. No backend/DTO/registry/executor/provider changes, new AI steps or dependencies.
- One implementation owner. Implementer does not start services, touch live dist, use real AI, commit, or dispatch other agents. Root verifies and saves final local commit after review.
- Current/adapted GET identity/async guards, unknown-submission same-key recovery, CAS save/activate/restore, frozen run snapshots, resize/pan/follow/mobile/reduced-motion must remain.
- Default single business graph; old mode URLs remain readable but do not restore two primary canvases. Both flowId and trialId must survive unrelated URL updates and refresh with GET only.
- Seed/skipped/partial/failed output never substituted by examples. Actual data and example descriptions are clearly labeled. Comparisons are per node and do not imply equal inputs or semantic quality.

## File map

- Modify `src/web/pages/PromptWorkbenchPage.tsx`: single workbench surface; owns prompt working/config and existing trial calls; supplies prompt/test rendering to flow sidebar; config controls move into “配置” foldout with compact summary. Trial history keeps one previous terminal result per node in this session.
- Modify `src/web/components/PromptFlowRunPanel.tsx`: one toolbar + business canvas; owns selected real member and business stage; sidebar tabs “输入与输出 / 提示词 / 测试效果”; settings/internal processing/config/trace behind Advanced. Bridge selected business AI node via callback; renderer slots receive the corresponding actual PromptNodeId. Explicit focus request from restored trial is separate from ordinary member selection so failed/internal selection is not overwritten by an effect.
- Extract `PromptNodePromptPanel.tsx` if useful: stateless guidance editor with workspace/nodeId/working/disabled/onChange props. Existing protection/variables in collapsible details; onChange only updates parent working.
- Extract `PromptNodeTestPanel.tsx` if useful: controlled preview/trial/read-recovery/results/comparison UI using existing parent callbacks. No second trial controller or duplicate POST/polling.
- Modify `PromptFlowStepDetails.tsx` (or add display-only overview): retain current keyed GET guard and warnings; compact presentation adds readable actual input/output summaries and places full data/request/raw/hash in advanced details. Old full detail view remains available for internal steps. JSON tree viewer may be reused only as display, not to mutate values.
- Modify styles and relevant web tests; business projection/canvas execution identities stay intact. Advanced auxiliary selector must expose all nine existing prompt nodes, including nodes outside chosen registry, in the same sidebar without a second main canvas. Non-AI finalization shows no misleading prompt or trial action.

## Task 1 — Coupled frontend surface

- [x] Write meaningful RED tests against the old surface: only one primary canvas; selecting a business node defaults to readable I/O and source labels; same sidebar edits prompts and tests once; no-AI final node and advanced/aux paths; per-node previous/current comparison; flow/trial dual query and refresh ownership; partial/failed artifacts remain reachable.
- [x] Run targeted RED and record actual failure evidence. Tests must fail on missing behavior, not missing imports. Six behavior failures are retained after restoring the incomplete locked dependency installation; the initial environment error is stored separately.
- [x] Implement single surface and bridges, retaining existing controller request/identity guards. Define bridge types in the consumer file; record any naming/interface adaptation in report rather than forcing a brittle implementation.
- [x] Retain pending/seed/skipped/failure distinctions; use node descriptions + labeled examples before execution, actual persisted content after execution. Display parsable raw output as a derived readable preview while preserving original raw JSON in advanced details.
- [x] Move flow start/input/branch/selectors into settings; main toolbar still states current branch/scope, visibly distinguishes independent testing from flow running, and displays request/elapsed/error states. Do not auto-start or auto-publish.
- [x] Keep explicit save/activate/discard/restore/reload and current config tree preview accessible via compact configuration controls. Dirty changes remain visible even with advanced settings closed.
- [x] Finish previous/current comparison without added AI calls; show input-source/hash difference warning, previous results restricted to same node. No previous result is reconstructed or invented on a fresh session.
- [x] Run the existing 11-file prompt UI/API-client focused scope plus any new behavior tests; update selectors for the approved unified UI but retain failure/identity/async assertions. Typecheck and isolated build to D evidence/isolated-web; no full suite repetition.
- [x] Produce report, final source hash manifest, RED/GREEN/typecheck/build evidence and ALL SOURCE STOP. Independent reviewer must approve spec+quality before publication. Fix concrete blockers and perform scoped re-review when needed.

## Task 2 — Root acceptance and delivery

- [x] Run isolated4451 recording gateway with real course generators disabled. Actual browser: desktop/mobile, one canvas, default I/O, prompt edit and retained working, one independent test and per-node comparison, full recorded flow and node transfer, failure/advanced GET, non-AI finalization, auxiliary nodes, resize, config preview. Paid AI0.
- [x] Confirm semantic truth: flow calls and independent calls are separate; no POST from refresh; raw/errors remain; current node isn't changed by unrelated stale GET. Use recording counts and actual UI evidence.
- [x] Snapshot formal runtime, verify no active user generation, merge only matching front assets preserving old assets; restart4450 with original configuration. Prefer a hidden background service launcher so the service is not tied to a transient command session.
- [x] Verify live page/assets, config hash/data preservation and existing four health/course/detail APIs; no formal AI starts. Close only owned4451, retain4450 and active worktree.
- [x] Archive reviewed source/test/browser evidence and save selective local commit; no push/merge/worktree cleanup. Update checkboxes and acceptance record with actual results and limitations.
