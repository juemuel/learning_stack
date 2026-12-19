# JSON tree preview independent review

**Spec: PASS. Quality: PASS for this bounded source/evidence review. No concrete blocker found.** Native browser focus/modal behavior, actual desktop/mobile layout and publication remain root's separate acceptance gates.

Baseline HEAD independently verified as `ebd82dc56a8bbdae67bbc8bc95ccf1b2613a673b` in `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`. Read review-brief.md, tree-report.md, implementation.diff, final hash manifest, actual untracked tree component/test, changed dialog/tests/styles and recorded RED/GREEN/typecheck/build evidence. Owner report states ALL SOURCE STOP. This reviewer made no source edits, tests, builds, services, provider calls, broad reruns or agent dispatches; only this evidence document was written.

## Recursive display and data integrity

- `src/web/components/PromptConfigJsonTree.tsx:6`–`:17` distinguishes null from objects, arrays from objects, and strings from other primitives. Object entries and numeric array indices remain separate children; empty containers retain their object/array type and zero count. Short strings use quoted JSON text, while null/boolean/number leaves retain their types. The implementation reads input without mutation.
- Lines 2–4 and 8–14 serialize the complete array of path segments for state/React keys and encode it for DOM IDs. A literal `a.b` key is distinct from nested `a` then `b`; numeric indices are distinct from string keys. Component `useId` prefixes avoid collisions between tree instances.
- Long or multiline strings are not parsed as JSON. Their collapsed summary is shortened only for display; the expanded preformatted text at line 14 uses the exact original string. React text rendering is used throughout, including HTML-looking content, with no HTML injection or new execution calls. The regression checks exact multiline text and absence of an injected image node.

## Expansion, reset and raw mode

`PromptConfigJsonTree.tsx:22`–`:27` defaults root and top-level `texts` to expanded while leaving long prompt strings collapsed. Manual expansion uses independent path overrides; both all/none actions clear overrides, so earlier manual choices cannot defeat the global action. Nested items inherit the selected all/none policy when subsequently rendered. Native buttons expose `aria-expanded` and valid controls targets when expanded; no incomplete ARIA tree keyboard model is declared. Enter/Space behavior is covered using native-button interaction.

`PromptConfigPreviewDialog.tsx:16`, `:20`, `:24` and `:26` reset source/view/session on reopening and reset tree/version disclosure state on source changes. A source switch returns to tree view. Raw/tree toggles preserve the same mounted tree within the current session. Raw mode still renders exactly `JSON.stringify(bundle, null, 2)`; tree/raw hiding is explicitly preserved in CSS. No source selection modifies the bundle or saves, enables, creates a file or invokes AI.

## Existing semantics and layout

Dialog lines 11–13 retain the previous real working/active/draft choice and exact-match metadata logic. Dirty working never receives a saved ID/hash; absent draft has no active fallback. Metadata is moved into Version Information, with the no-saved-record explanation intact. Read-only status remains visible outside the disclosure.

Native showModal, close-button focus, cancel handling, Escape propagation suppression and connected-opener focus restoration remain at lines 16–18. Existing dialog/Page regressions are retained with assertions updated to select raw view and expand metadata. Source inspection and jsdom shims do not establish native top-layer behavior; root checks that in the browser.

The CSS delta reserves a viewport-bounded dialog reading area with `min-height:0` and its own scrolling; version details have a separate height bound. Controls wrap, source label explicitly overrides inherited column/width rules, expanded strings wrap, and keyboard focus remains visible. Existing mobile flow sizing, 280px camera, sidebar, business 7/3 projection and page behavior are untouched. Actual sizing/scroll usability is not inferred from these rules.

## Evidence checked

- All **6** entries in `tree-source-hashes.json` independently match the stopped source/tests, including the new tree component and test.
- Fresh read-only `git diff --check` exited 0 with LF/CRLF notices only. Diff against `ebd82dc5` is empty for backend modules, shared DTOs, web APIs, product pages, FlowRunPanel, ExecutionCanvas and business projection. Existing CAS/query/trial/execution behavior is therefore unchanged by this patch.
- Actual RED logs show **1 failed / 3 skipped** dialog test for the absent default tree and **4 failed** component tests against the typed empty seam; no missing-module failure is claimed as evidence.
- Actual `tree-green.txt`: **11 files / 109 tests passed**, 9.53s. Typecheck log contains both TypeScript projects without diagnostics; report records exit 0. The report explicitly identifies the final CSS-only source-row override as after GREEN; these tests are not relabelled as a later run.
- Final isolated build log reports **156 modules**, success in **127ms**, assets `index-Dz7QNW1W.css` / `index-CM5cfzKd.js`, with exit 0 recorded in the report.

These are existing implementer-run logs independently inspected, not reviewer reruns. No additional source uncertainty justified another test run and no minimum fix is requested. Keep source stopped for root's real native-modal, desktop/mobile scrolling and layout acceptance. This review grants no full-suite, provider, publication or teaching-quality claim.

## Mobile field-row follow-up

**Spec: PASS. Quality: PASS for the six-line mobile CSS follow-up. No source blocker found.** Inspected the appended tree-report.md, latest build log, final manifest and `styles.css:1165`–`:1170`. At widths <=700px the existing native toggle becomes a two-column grid: 12px arrow and `minmax(0,1fr)` field-name space. The key occupies row 1 and type/count occupies column 2, row 2 with its former auto margin removed. Thus count text no longer competes with the field name for width. Existing key wrapping and native toggle/focus behavior remain; desktop stays under the previous flex rules.

All **6** entries in `tree-mobile-source-hashes.json` independently match current source/tests. The **5 non-CSS hashes are identical** to the previously reviewed manifest. Fresh `git diff --check` exited 0 with LF/CRLF notices only. The actual `tree-mobile-build.txt` reports **156 modules**, success in **130ms**, explicit `exit=0`, and final assets `index-CN6itz4o.css` / `index-CF9Ai4Oz.js`; these supersede the prior build for acceptance.

No tests/typecheck, services or source changes were performed by this reviewer for this CSS-only correction. Earlier semantic/modal verdicts remain unchanged. Root's fresh native mobile screenshot and geometry check remain separate; this addendum does not claim their results.
