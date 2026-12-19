# 前端 Round 2 · 所选流程终态刷新摘要

结果：**实现与针对性验证通过，待独立审阅/部署。** 实际源码为 C 工作树 app。本轮未写 live dist、重启服务、调用 AI/浏览器、修改 D 运行数据或提示词配置。

## 最小修复

只修改 `src/web/components/PromptFlowRunPanel.tsx` 所选流程 GET 轮询分支：queued/running仍安排下一次GET；succeeded/failed/interrupted则 `setLibraryRefresh(previous => previous + 1)`，让已有 WorkbenchLibrary 与 WorkbenchPublications 只读重拉摘要。调用位于原 cancelled、flowTarget 和返回flowId守卫之后。

没有改后台轮询机制、所选与inflight身份、unknown原intent/key/body、下一次输入或working提示词。执行中每次poll不刷新列表，终态停止poll；libraryRefresh不属于该轮询effect的依赖，不形成循环。不增加POST。

## TDD与验证

新增 `tests/web/workbench-selected-terminal.test.tsx`：逐一验证 succeeded/failed/interrupted。连续两次running GET时列表/publications各只读1次；终态后记录按钮变成实际终态，列表/publications各恰好增读1次；等待超过一个轮询间隔不再GET/重复刷新；start/preview零调用。

执行目录：`C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`，Node为`D:/Dev/runtimes/node/current/node.exe`。

- red：`node_modules/vitest/vitest.mjs run tests/web/workbench-selected-terminal.test.tsx --reporter=json --outputFile=D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round2/red.json`；3/3失败，缺失库终态按钮，真实复现摘要滞后。
- green与原行为回归：`node_modules/vitest/vitest.mjs run tests/web/workbench-selected-terminal.test.tsx tests/web/workbench-navigation.test.tsx tests/web/workbench-library.test.tsx tests/web/workbench-library-client.test.ts tests/web/prompt-flow-run-panel.test.tsx --reporter=json --outputFile=D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round2/green.json`；**51/51通过**，覆盖原历史切换/迟到GET/后台运行/unknown同keybody等。
- `node_modules/typescript/bin/tsc --noEmit` 与 `node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit` 都exit0，输出存`typechecks.json`。
- `node_modules/vite/bin/vite.js build --outDir D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round2/build` exit0；167modules，单bundle>500kB既有警告仍在。

源代码及新增测试已保存此目录`before/after`；新增文件无before。`source-manifest.json` 两个文件actual/after一致。React检查：复用已有refresh输入而不重建组件/客户实例，不在state updater内执行副作用，保留effect依赖和清理守卫。

## 供root审阅后部署的构建产物

本轮构建只写D目录，没有复制到live：

1. `build/index.html`
2. `build/assets/index-CEWKthEc.css`（44.41kB）
3. `build/assets/index-tFvT8A-b.js`（534.28kB）

精确字节与SHA256见`build-manifest.json`。root独立审阅通过后再决定部署与实页验证。
