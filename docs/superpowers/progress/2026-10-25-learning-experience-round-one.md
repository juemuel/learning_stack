# Execution ledger — plan: docs/superpowers/plans/2026-10-25-learning-experience-round-one.md

- 2026-10-25：方向与第一轮设计、实施计划已收口，按用户授权连续执行。
- Pre-flight：Task 1 共享 DTO → Task 2 页面客户端；Task 3 验证实际服务与前端。无相互冲突的接口。
- Ruling：在用户指定 D 工作区原位开发，保留已有修改，不创建历史 C 工作副本；本轮不混合提交已有工作。用户已明确要求此工作区并授权推进。
- Ruling：本轮误区档案采用既有归档错题定义，呈现可核对的复习事实；AI 错误原因诊断列入后续，避免新增生成链路与延迟。
- Builder review：独立审阅确认范围可行；已采纳 recovery-required 优先、历史时间使用会话开始时间、聚合不嵌套课程锁、DTO 字段白名单四项约束。
- 环境诊断：初始全量测试在 Windows sandbox Temp 的原子 rename 与本地 HTTP 连接受限；已将 TEMP/TMP 定位到 D 的 .superpowers/round-one/tmp。原基线 82 个文件失败受环境干扰，不能作为产品回归结论。
- Task 1: complete — 服务与档案首批 5 项回归通过；补充真实应用 HTTP 装配回归。
- Task 2: complete — 新服务/页面与 App、课程入口共 21 项回归通过；制作库重试用例同步独立首页端点，随后 8 项档案/制作库回归通过。
- 独立代码审阅：未发现额外隐私、查询副作用或导航问题；历史题源保持 immutable resolver，原有当前章节详情路由不能冒充历史原讲解。档案改为显式当前课程链接并显示来源章节标识；历史指针变化回归锁定原题保持。
- 浏览器验收：隔离服务 `http://127.0.0.1:4457`，显式离线生成器，真实 AI 调用 0。桌面首页、390px 手机导航与档案、展开真实复习记录、档案进入错题会话、首页进入 v2 学习会话、制作区工具隔离均已通过；控制台 error 为空。手机 DOM 内容宽 390px，无横向溢出。
- 浏览器证据：`round-one-home-desktop.png`、`round-one-mistakes-mobile.png`。验收入口脚本：`apps/learning-studio/scripts/learning-home-acceptance-server.ts`。
- `pnpm typecheck`、`pnpm build` 均已通过；构建提示单 bundle 大于 500KB，本轮未加入新依赖。
- 最终代码第一次全量：1600 通过、5 跳过，仅既有工作台 archive/library 两项磁盘密集用例超过默认 5000ms。没有修改测试断言或产品逻辑来绕过超时。
- 最终全量复核：`pnpm exec vitest run --testTimeout=15000 --maxWorkers=4`，173 文件通过、1 文件跳过；1602 项通过、5 项跳过，退出码 0，耗时 77.02 秒。日志 `round-one-tests-complete.log`。调整仅为本轮运行参数，仓库测试配置未改。
- Task 3: complete — 独立审阅、全量测试、类型、构建、桌面/手机浏览器链路均完成。

## 交付与运行边界

- 实现位于指定 D 工作区，既有修改保持原样；未混合提交、推送或合并。
- 方向与设计文档、实施计划及 README 已同步最终范围。
- 首次交付时未启动或重启正式 4450，留下的 4457 隔离样例页导致用户误以为原课程消失。排查确认浏览器位于 4457，4450 当时无监听进程；D 中原课程与 7 个旧课程归档均存在。
- 用户反馈后，已用规定 `scripts/start-learning-studio.ps1 -SkipBuild` 从 D 启动正式 4450，使用原 `.learning-studio/cfa-adaptive`、data 与本地配置；没有停止任何既有正式进程，没有重新导入、清空或移动课程。
- 浏览器已切回 `http://127.0.0.1:4450/learn/courses`，确认 CFA Level I、Level II、中华术数、JLPT N4/N5、OpenCV、Quant 101 等课程显示。截图 `round-one-formal-courses-restored.png`。
- 4457 仅为本轮创建的临时离线样例服务，正式入口恢复后关闭，避免再次混淆。
