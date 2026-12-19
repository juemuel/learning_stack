# Task 2 前端实施报告

实际源码：`C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`。没有修改 D 旧应用、服务启动状态、运行时提示词或 accepted 配置，没有调用真实 AI 或发布课程。

## 完成行为

- 工作台左侧“记录与课程”库：服务端查询/状态筛选/分页；历史只读选择；损坏记录保留问题说明；正式课程均可显示，非工作台来源明确暂无执行记录；“以此课程创作”只准备下一次输入，保留当前查看记录。
- 紧凑顶部运行工具、查看身份；课程需求与高级输入为独立抽屉，配置为独立 overlay；首次进入输入抽屉打开，运行/查看历史/点节点回到画布。保留右侧节点详情与拖拽宽度。
- viewed flow、next draft、提交原 intent 和 inflight flow 分开。用户在 POST 等待期间查看历史，迟到提交确认仍被保存并继续后台 GET；历史不会替代下一次课程需求；原提交结果 unknown 时确认沿用同 key/body。
- 定稿工作台与学习预览都 GET 持久发布关系；区分多次发布、pending、missing、unknown、ledger issues。预览刷新无需 POST 即恢复正式课程入口。
- 正式课程详情、学习页主视图按服务端可信 origin 提供返回创作工作台链接。学习页前置加载/失败/已完成重定向阶段不额外请求 origin，保留已有预检请求行为。

## 文件与证据

新增生产文件：`src/web/api/workbench-library-client.ts`、`src/web/components/WorkbenchLibrary.tsx`、`WorkbenchCourseReturn.tsx`、`WorkbenchPublications.tsx`。

修改生产文件：`PromptFlowRunPanel.tsx`、`WorkbenchCourseSourcePicker.tsx`、`PromptWorkbenchPage.tsx`、`CourseDetailPage.tsx`、`VersionLearningPage.tsx`、`WorkbenchLearningPreviewPage.tsx`、`src/web/styles.css`。

新增测试：`tests/web/workbench-library.test.tsx`、`workbench-library-client.test.ts`、`workbench-navigation.test.tsx`。已有测试按新的输入入口、库侧栏作用域、独立 publications GET 更新：`PromptWorkbenchPage.test.tsx`、`prompt-workbench-unified.test.tsx`、`workbench-learning-preview.test.tsx`。

每个修改文件保存 `before/` 与 `after/`；新增文件无 before。`source-manifest.json` 给出实际与 after SHA256 相等校验。精确 C 写入通过 `sync.mjs`，源是 D stage，仅允许 src/tests 下明确文件路径。

## 验证

执行目录均为上述 C app；可执行为 `D:/Dev/runtimes/node/current/node.exe`。

1. 初始新增行为 red：`node_modules/vitest/vitest.mjs run tests/web/workbench-library.test.tsx tests/web/workbench-navigation.test.tsx --reporter=json --outputFile=.../red.json`，2 项失败（缺接口/组件），保留原失败输出。
2. 专项 green：`node_modules/vitest/vitest.mjs run tests/web/workbench-library.test.tsx tests/web/workbench-library-client.test.ts tests/web/workbench-navigation.test.tsx --reporter=json --outputFile=.../green.json`，10/10 通过。
3. 完整前端回归：`node_modules/vitest/vitest.mjs run tests/web --reporter=json --outputFile=.../final-web-regression.json`，364/364 通过。
4. `node_modules/typescript/bin/tsc --noEmit` 与 `node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit` 都 exit 0，复核输出存于 `typechecks.json`。
5. `node_modules/vite/bin/vite.js build` exit 0；167 modules，CSS44.41 kB、JS534.00 kB。已有单 bundle >500kB 警告仍存在。实际默认 build 写入 C `dist/web`；root 提醒改 outDir 时 build 已完成，已如实通知，不重复构建。

专项断言覆盖：历史分页与损坏记录、可信回链、publication 重挂载 GET 恢复和不可用态、正式课程仅选择下一次来源、服务端筛选参数、client 身份拒绝、需求保留、unknown 原请求、运行时切历史仍轮询/可返回、迟到历史 GET 隔离。旧回归验证 working edits、dirty/save/freeze 和正式学习流程仍成立。

## 布局预算与限制

桌面 CSS 的总高度预算约206px（工作区栏及边距68 + 标题24 + 运行栏32 + 查看栏20 + 画布工具条至多34 + 提示20 + gaps/borders8）。因此720/800/900高的预期 viewport 约514/594/694，即71.4%/74.3%/77.1%。1280与1440宽度均应用同一固定高度预算；输入/config展开不进入 flex 高度流。旧小屏 flex:0、viewport280px 已用更具体选择器覆盖；小屏库为独立 drawer。

这是 CSS 预算，不是浏览器实测。没有调用外部 Playwright 或浏览器；root 将在实际1280×720页面测量，且不得把预算声称为1280×800/1440×900实测。

已按 react-best-practices 检查：稳定 client 实例、effect cleanup/AbortController/token 身份守卫、严格模式 mounted setup、列表稳定 key、独立输入 label/aria/dialog/Escape 与回焦、避免历史摘要读取 raw。没有加入新 UI 框架或运行时依赖。独立审阅与真实 UI/AI 验收仍由 root 执行。
