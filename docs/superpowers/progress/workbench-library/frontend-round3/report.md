# 前端 Round 3 · 来源记录时间显示

完成，待独立审阅；未部署、重启、调用AI/浏览器或修改运行数据。

实际产品只改 C app `src/web/components/WorkbenchLibrary.tsx`：记录摘要在来源课程/v2之后同一紧凑段落显示已保存startedAt的本地中文时间，随后仍显示AI调用次数。无来源的记录也使用同一时间格式。不增加标题/重复信息。null、空或无法解析的时间明确显示“创建时间未知”，不使用当前时间兜底。

测试修改仅 `tests/web/workbench-library.test.tsx`：新增3项，验证有source的真实日期、source/version/calls同段保留，以及null/非法日期明确未知。

TDD red：原库6项通过、新增3项失败，证据`red.json`。修复后专项库/client/nav/终态摘要刷新回归 **19/19通过**，证据`green.json`。

命令执行目录 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`，可执行 `D:/Dev/runtimes/node/current/node.exe`：

- `node_modules/vitest/vitest.mjs run tests/web/workbench-library.test.tsx --reporter=json --outputFile=D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round3/red.json`
- `node_modules/vitest/vitest.mjs run tests/web/workbench-library.test.tsx tests/web/workbench-library-client.test.ts tests/web/workbench-navigation.test.tsx tests/web/workbench-selected-terminal.test.tsx --reporter=json --outputFile=D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round3/green.json`
- `node_modules/typescript/bin/tsc --noEmit` 与 `node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit` 均exit0，见`typechecks.json`。
- `node_modules/vite/bin/vite.js build --outDir D:/proj/learning_stack/docs/superpowers/progress/workbench-library/frontend-round3/build` exit0，167modules。既有单bundle>500kB警告仍在。

两个源码/测试文件的before/after与source-manifest.json齐，actual/after一致。无effect、client、state或事件机制改动；React检查为纯显示formatter，不引入共享状态或时间伪造。

供root审阅后统一部署的三个D构建文件：`build/index.html`、`build/assets/index-CEWKthEc.css`（44.41kB）、`build/assets/index-C6-WhnKM.js`（534.36kB）。字节与SHA256见`build-manifest.json`。没有copy live，待新真实流程终态后由root统一处理。
