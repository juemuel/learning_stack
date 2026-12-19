# Task 2 前端 fix round 1

本轮仅修改实际 C 工作树的 `src/web/components/WorkbenchLibrary.tsx`、`WorkbenchCourseReturn.tsx` 和 `tests/web/workbench-library.test.tsx`；before/after 与 source-manifest.json 留存此目录。没有修改后台、其它组件状态、运行时配置，没有调用 AI、发布课程或重启 live。

修复：

- 不可承接的旧课程保留查看链接，显示“仅可查看，暂不可承接：实际 reason”，创作按钮 disabled，handler 也检查 available。
- 无可信发布目标 origin 时，仅陈述“没有本工作台的发布来源记录”，不再由此推断没有作为 source 的执行记录，也不宣称不可用课程可创作。
- 课程卡增加“查看相关创作记录”：只切库到 records、清 status 并使用 server query=courseId；后续分页仍保留此查询。从完整服务端记录筛选，不伪造历史。已有 origin 仍有直达可信创作记录的链接。过滤不调用 onSelectFlow/onChooseCourse/freeze，不改变 selected flow、next working、inflight。

TDD：先只同步测试，`red.json` 6 项中3失败（正确捕捉旧文案、enabled按钮与缺查询入口）；再同步产品修复，`green.json` 19/19通过。

验证目录为 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`；可执行为 `D:/Dev/runtimes/node/current/node.exe`：

- `node_modules/vitest/vitest.mjs run tests/web/workbench-library.test.tsx --reporter=json --outputFile=D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round1/red.json`
- `node_modules/vitest/vitest.mjs run tests/web/workbench-library.test.tsx tests/web/workbench-library-client.test.ts tests/web/workbench-navigation.test.tsx tests/web/workbench-learning-preview.test.tsx --reporter=json --outputFile=D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round1/green.json`
- `node_modules/typescript/bin/tsc --noEmit` 与 `node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit` exit0，输出在 typechecks.json。
- `node_modules/vite/bin/vite.js build --outDir D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round1/build` exit0，167 modules；仅写 D build，未写 live dist/web。单 bundle 500kB 警告仍存在。

新增行为测试覆盖不可用旧课程仍可查看但不触发创作；可用 source origin=null 的准确说明；related 查询明确 source courseId、清旧status、server分页、onSelectFlow/onChooseCourse/freeze均0调用。保持上一轮未知提交及后台轮询等针对性回归通过。

## 已选记录 GET 等待文案补充

再按 root 实页发现补充 `PromptFlowRunPanel.tsx`：只调整 phase 最末分支，有 flowId 而尚无可见 GET 记录时显示“正在读取所选记录…”，无 flowId 才显示“尚未运行流程”。未修改 inflight、提交、轮询或调用逻辑。

`workbench-navigation.test.tsx` 新增 deferred GET 断言：已选历史 ID 明确显示、等待文案正确、不显示未运行、0 start；GET 完成后恢复实际终态。`loading-red.json` 1失败/5项，`loading-green.json` 55/55通过（上述4文件加 `prompt-flow-run-panel.test.tsx`）。前后端 tsc 再次 exit0，manifest 已包含本次新增2文件并实际/after全匹配。D outDir build 再次通过，JS534.28kB；未动 live dist 或重启。
