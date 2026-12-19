# Highlighted course input and new topic

ALL SOURCE STOP. Baseline e9245a185054deb1aa03d659b4b336e24c68b6d8. Only PromptFlowRunPanel.tsx, styles.css and new prompt-flow-new-topic.test.tsx changed.

The sentence entry is an accent-bordered card with “①填写课程需求” and “②运行 → ③点节点查看结果”. Its accessible textarea name stays “你想学什么”. The prominent toolbar “新主题” action locally resets the next form to adaptive/course-contract/simple, history override off and first-slot-only. It clears prepared editor provenance and stale local instructions/preview, folds settings, preserves userBrief/customText/historyText, and focuses the textarea once after mounting. It does not prefill the requested theme, submit, fetch, or change the old run/URL/frozen intent; the existing scope note distinguishes the retained record.

Both button and handler guard busy (including synchronous busyRef), active/queued run, any submission including unknown, reading/read interruption, disabled host and restored flow identity not yet loaded. Existing form-signature/editor abort guards and POST/key/query controllers remain. Focus changes only with an explicit local action, not ordinary typing.

entry-red.txt: 6 meaningful behavior failures before implementation. entry-initial-green.txt: 6 passed. Final entry-green.txt: 6 affected files, 118 passed, exit 0, including restored loading, interrupted/disabled host, unknown payload preservation and focus behavior. entry-typecheck.txt, entry-diffcheck.txt, entry-new-whitespace.txt: exit 0. entry-build.txt: isolated Vite build exit 0, exclusively web-entry; JS index-BGkw-vCA.js / CSS index-B51mYinO.css. Existing Vite advisory 500 kB chunk warning retained (503.69 kB JS / 148.73 kB gzip), not suppressed.

React review: stable hooks; post-mount focus with an action counter; controlled fold state; existing async identity guards retained; no new network or execution controller. No backend/shared contracts/dependencies/prompt/gate/config changes, service work, live publication, AI or commits. Parent owns independent review, native viewport acceptance and the real run with the user's exact sentence. Final source/assets/check manifest: entry-final-source-hashes.json.
