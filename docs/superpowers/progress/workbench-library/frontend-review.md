# Independent Task 2 frontend review — PASS

Reviewed actual C source, Task 2 brief/design/plan, implementation report, source manifest and before/after test changes. No product edits, live restarts, AI calls or subagents were used. Actual browser measurements remain root acceptance work.

## State and request isolation

- Viewed flow comes from the selected URL identity; form state remains a separate next-draft input. Selecting history closes the input drawer and changes only the viewed flow/node selection, preserving the brief, current prompt working bundle and transfer settings.
- The pending submission uses a frozen `intent` and independent generation token. An unknown submission retries that exact key/body even after viewing history. A late successful POST acknowledgement is retained as `inflight` without replacing a different selected history record.
- Viewing another record starts an independent background poll for the owned inflight flow; a return button restores it. Selected GET responses are aborted/cancelled and checked against `flowTarget`, preventing late history responses from replacing a newer selection. Background updates also check identity and revision. Unmount cancels polling.
- Selecting an existing course prepares only the next source input. It does not manufacture flow history or change the selected frozen record. Source freeze preserves the original source/blueprint identity and invalidates stale preparations when selection changes.

## Persistent publication links and trusted return navigation

- The workbench and candidate preview read publications via GET. Remount/refresh does not require republishing. Successful POST increments the GET refresh token; multiple publications remain separate and pending/missing/unknown records are explanatory text instead of active course links. Receipt issues are visible.
- Course overview and the main version learning view obtain return links solely from the origin endpoint. No arbitrary flow query is treated as a course origin. Client validation additionally checks requested origin course identity and requested publication flow identity. Internal links are encoded/validated; missing origin displays the explicit no-workbench-record message where applicable.
- Source and record list requests use abort/generation guards. Filtering/paging calls the server API, preserving its complete-set semantics. Unreadable records cannot be selected as fabricated successful runs.

## Layout and original functionality

- Input drawer closes by button/Escape and returns focus to its trigger. Configuration overlay closes similarly and restores its summary focus. The nested JSON dialog already stops Escape propagation, preserving correct topmost-dialog behavior.
- Both overlays are outside the flex height budget. Final specificity rules restore flexible camera sizing over the older mobile fixed-height rules; desktop720-height budget is approximately514px (71.4%). This is a source-level budget assessment, not a measured rendered result. Root must still measure 1280×720/800,1440×900 and narrow layouts and check drawers/dragging.
- Original editable/protected guidance, configuration file preview, save/activate/restore, node input/output details, transfer settings, individual node tests, elapsed state, failure inspection and resize controls remain reachable. Advanced controls were relocated rather than removed.
- Existing tests were adapted to opening the new input drawer, scoping selectors to the actual node sidebar and mocking the new independent GETs. Core assertions about working edits, configuration save/freeze, unknown publication replay and formal learning behavior were retained. Added late-ack/late-GET cases improve meaningful coverage.

## Verification

- Independent targeted client/library/navigation tests: **10/10 PASS** (`frontend-review-focused.log`).
- Independent frontend TypeScript no-emit check: **PASS** (`frontend-review-tsc.log`).
- Inspected implementer evidence: compatibility45/45 and complete web364/364 PASS; frontend/server tsc exit0; Vite build successful;17-file actual/after SHA manifest matches.

No blocking findings. Remaining acceptance is the actual browser layout/focus/navigation check and real AI3–4-question teaching-quality evaluation, which this code review does not replace.
