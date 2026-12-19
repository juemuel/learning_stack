# 课程总览 UI 冲突合并候选

仅 D 证据 staging，尚未应用 C 或 D 产品。三个候选相对目录：

- src/web/pages/CourseDetailPage.tsx
- src/web/styles.css
- tests/web/course-detail-page.test.tsx

## 合并来源与保留功能

以当前 C 成熟页面、CSS、测试为功能基线。D 最新页面 delta 相对 `workbench-visual-fix/after-1-CourseDetailPage.tsx`，D 最新 CSS delta 相对 `after-1-styles.css`；D 测试新增意图相对 D Git HEAD。Git 只用命令级 safe.directory 读取，未写配置或创建 C 提交。

移植 D 2026-10-12 的 showAllVersions=false、零完成回退全部、已完成/全部筛选、继续学习卡和其完整 CSS。默认只看已完成的用户预期保持。全列表模式不重复显示继续卡。隐藏行前仍采用完整版本顺序判断锁定，未通过过滤改变前置链。

保留 C 的 WorkbenchCourseReturn、adaptive / compat 实际流程说明、已完成版本 /details 只读入口、导入课程同时显示 AI 版本路线与旧 HTML 资料、状态读取失败显式错误而非静默回退、所有其他加载/学习流程代码。CSS 在 C 全量成熟 CSS 尾部追加 D 最新 96 行，不用 D 旧 CSS 覆盖画布/侧栏/归档等样式。

测试保留 D 新默认筛选/继续入口/切全部显示锁定断言，保留 C 导入课程/运行模式/错误回退额外测试。D 原 v1 completed 链接断言仍指旧 /versions/v1，改为 C 成熟 /versions/v1/details，属于保留既有只读安全功能，不是恢复旧行为。导入课程默认看已完成后，v2 在继续卡中仍可进入；其链接 accessible name 含版本号，用匹配标题的 regex 断言；锁定行断言先切全部。

## continueVersion 链接核查

`find(!completed)` 返回整个路线的第一个未完成版本，必无更早未完成版本，因此本身不绕过锁定。不能因为之后某版 ready 而改选它。当前候选保留 D 这一逻辑，新增有意义的 v1 completed/v2 running-notready/v3 ready 锁定测试，确认继续卡只能指向 v2，不能出现 v3 链接；切全部仍按 v2 前置锁定 v3。

ready=false 不能简单等同不能进入：adaptive 版本首次入场需要进入学习页生成当前活动。C VersionLearningPage boot 重新读取版本状态，已完成导航 /details，存在前置未完成则不建 session；服务端同样检查。compat 缺内容/生成中由学习页与服务端受控提示处理。继续卡和现有全路线入口使用相同路由，并非新绕过 API。所以没有发现需要在卡片上另加 ready 禁用的锁定 bug；未擅自禁用合法 adaptive 首次生成入口。

## 证据与验证边界

`../ui-before/c`、`ui-before/d` 保存三份 C/D 产品原文；另存两个视觉同步基线和 D HEAD 测试。三个 after 候选是本目录文件。`../ui-hashes.json` 包含 C、D、staged SHA256；`../ui-merge.diff` 是相对 C 的完整差异；`../merge-ui.mjs` 是可复核构造过程。

`../verify-ui-stage.mjs` 使用实际 C Vite transformWithOxc 对两份 TSX 做语法转换验证，exit0，无语法诊断；C/D 原三文件 hash 全部不变，证据 `../ui-stage-verification.json`。这不是类型检查或行为测试。最初尝试 TypeScript 编译 API，实际 TS7 包仅导出版本信息，遂改用已有 Vite Oxc 转换；不冒称 TS 编译已通过。

按父代理分工，此处不写实际产品、不启服务、不跑真实 AI、不把 stage 链接到学习数据。父代理统一应用 D 后运行完整测试与类型检查；当前新增/合并的行为断言尚未在最终 D 合并树上执行，不提前宣称绿色。
