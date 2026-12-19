# Task 2 frontend implementation

实际源码：C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio。D 旧 app 未更改。现有文件 first-before 与全部 after 副本位于本目录 before/after；精确同步脚本 sync.mjs 禁止 parent traversal。

## Changes

- 抽取 TeachingSections 与 ActivityTeachingView，题目锚点、末尾侧栏、五种输入和正式反馈样式复用。VersionLearningPage 的 ActivityQuestions 保留正式幂等 mutation 与 refresh，仅替换展示实现。
- 新候选 client 消费实际共享 DTO，校验教材/题目及来源基本字段、候选 flow 身份、freeze 身份、正式入口 URL。候选完整答案仅供本地预览，不扩展正式 Learning DTO。
- 独立 preview 路由读取真实候选，活动视图以 flowId/outputHash 重置。本地 judgeAnswer 使用现有 shared 规则；自检/回忆明确非正确掌握，短答仅本地规则、不调用 AI。
- 课程视图显示真实 Contract.competencyGoal，只显示实际已生成活动，其他 slots 与版本教材明确尚未生成，完整课程来源不足则解释。派生后版本显示前序排除与没有复制掌握证据。
- 发布必须点击打开确认，再明确确认。expectedOutputHash/title/key 原 body 在未知结果时冻结，禁止改标题或取消，使用原请求重试。专用 `workbench-publish-intent:${flowId}:${outputHash}` sessionStorage 仅在点击确认发布时写；普通 GET/试答不写。重挂载恢复同 key/body，验证 flow/hash/字段/标题长度；成功或明确 4xx 清除。与正式 learning namespace 完全独立。成功回链正式课程。StrictMode cleanup/setup 已验证。
- 工作台新增创作来源选择。已有课程 GET 列表、冻结 sourceRef/PlanContext，自动设置 activity-plan、版本 ID 选择器、首槽与未知历史；不要求填写 JSON。参数变更使来源失效，advanced 修改起点/上下文会阻止错误来源组合；已显示 flow 保持独立。
- 成功实际 final gate 显示学习效果/课程预览入口，失败不显示。App 添加 preview route，独立样式适配窄屏。

## Files

新增 src/web/components/{TeachingSections,ActivityTeachingView,WorkbenchCourseSourcePicker}.tsx；src/web/pages/WorkbenchLearningPreviewPage.tsx；src/web/api/workbench-candidate-client.ts。

修改 src/web/pages/VersionLearningPage.tsx；src/web/components/PromptFlowRunPanel.tsx；src/web/app/App.tsx；src/web/styles.css。

新增 tests/web/{activity-teaching-view,workbench-learning-preview,workbench-source-input}.test.tsx 与 workbench-candidate-client.test.ts。

## Verification

先行 red：共享 renderer/page 尚未存在，source label 与 success links 尚未实现；各阶段后续 green。

使用 Node D:/Dev/runtimes/node/current/node.exe：

- `node_modules/vitest/vitest.mjs run tests/web/workbench-candidate-client.test.ts tests/web/workbench-learning-preview.test.tsx tests/web/workbench-source-input.test.tsx tests/web/activity-teaching-view.test.tsx tests/web/version-learning-page.test.tsx tests/web/adaptive-learning-page.test.tsx tests/web/completed-version-details-page.test.tsx tests/web/prompt-flow-run-panel.test.tsx tests/web/prompt-flow-editor-retry.test.tsx tests/web/prompt-flow-new-topic.test.tsx`：10 files / 107 tests PASS；完整 JSON 为 test-results.json。
- `node_modules/typescript/bin/tsc --noEmit`：PASS。
- `node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit`：PASS。
- `node_modules/vite/bin/vite.js build`：PASS，163 modules；单主 bundle 522.42 kB，Vite 大于 500 kB 提醒，无构建失败。

Final refinement coverage：Contract 目标展示、发布跨页面重挂载原 key/body 及 success 清除、预览 GET/试答零存储写、4xx 清除、坏身份/输出 hash 记录拒绝复用、来源 freeze 卸载 signal abort 及迟到响应不回写。候选 provenance 全部 hash 字段在 client schema 保留。vercel:react-best-practices 检查多组件 Hook、cleanup、StrictMode、事件 mutation、纯展示及表单可访问性，没有额外性能重构。

本代理未启动或重启服务，没有真实 AI 调用、正式发布或用户数据 mutation。真实浏览器/AI/发布验收由 root 继续；无需据上述 UI 验证声称教学质量达标。
