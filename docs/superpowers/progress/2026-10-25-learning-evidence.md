# Execution ledger — plan: docs/superpowers/plans/2026-10-25-learning-evidence.md

- 用户已确认方向并要求继续，沿用前轮连续原位执行方式，保留原课程与现有改动。
- Pre-flight: Task 1 DTO 只影响首页；Task 2 详情证据采用独立 DTO，不与复习调度耦合；Task 3 只在 idle 条件下更新正式服务。
- Ruling: 本轮以真实作答结果呈现“学会的证据”的基础，不引入额外 AI 诊断；完成章节不等于能力认证。
- Task 1: complete — 旧课程独立可见、同 ID 去重、独立失败降级和首页入口共 10 项回归通过。
- Task 2: complete — 不可变来源与检查点级汇总接入两种已完成内容；62 项相关回归通过。独立审阅补充 malformed attempts 容器/事件的受控恢复，先复现失败，再修正，34 项证据/详情回归通过。
- 独立审阅：来源、统计、字段白名单与只读路径未发现其他功能问题。未保存历史 attempts 与损坏记录分别处理，不用空证据隐藏损坏数据。
- 最终全量：`pnpm exec vitest run --testTimeout=15000 --maxWorkers=4`，175 文件通过、1 文件跳过；1620 项通过、5 项跳过，退出码 0，用时 74.38 秒。日志 `learning-evidence-tests-final.log`。
- `pnpm typecheck`、`pnpm build` 均退出 0；未新增依赖。
- 正式更新：核实 4450 为 D 盘规定启动入口，12 个 adaptive jobs 全部 succeeded、56 个 prompt flows 全部终态、2 个 trials 全部 succeeded，未发现 pending intents/queued/running。再次核实后替换 idle 进程 46128，使用规定 launcher、原 data/runtime/.env，隐藏窗口运行。
- 运行数据保护：更新前后 `.learning-studio/cfa-adaptive` 均为 2632 文件，逐文件 SHA256 比对 changedEntries=0。
- 真实 API 验收：首页 6 门已激活课程、5 门其他已有课程，目录可用；CFA v1 原学习内容仍为 legacy-html，证据如实为 null。其历史完成标记没有被当作已保存作答。
- 浏览器：正式 4450 首页呈现全部原课程入口；已完成 CFA v1 显示学习证据与历史缺少作答提示，原 HTML 仍可读；390px 视口检查 contentWidth=clientWidth=375，无横向溢出；未通过浏览器创建学习会话或提交答案。
- 截图：`learning-evidence-home.png`、`learning-evidence-completed.png`、`learning-evidence-mobile.png`。正式入口 `http://127.0.0.1:4450/learn`，未向用户保留样例预览入口。
- 旧课程区域补充截图：`learning-evidence-existing-courses.png`；正式浏览器控制台 error 为空，最终保留真实首页。
- Task 3: complete.
