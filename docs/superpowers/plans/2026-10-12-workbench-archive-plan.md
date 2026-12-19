# 工作台归档实施计划

状态：1–6全部完成。设计/计划、前后端实现和最终证据独立审阅均PASS，真实UI归档/刷新/恢复通过；原1871文件全部不变，仅一归档sidecar新增且测试记录已恢复。部署4450，可验收，证据../progress/workbench-archive/acceptance.md及final-review.md。

实际源码C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio，无Git元数据不虚构提交。D保存快照/测试/证据。Design见../specs/2026-10-12-workbench-archive-design.md。

1. 独立子代理审阅设计与计划，修复问题后实施。
2. 后端按TDD实现archive DTO/list input，独立原子metadata store及终态PUT，过滤/cursor/损坏兼容，target/origin不受归档影响。测试并tsc。
3. 前端按TDD实现client请求/默认值、scope选择、归档/恢复/busy/error按钮及保留主区状态，复用CSS。保持旧mock兼容，测试并tsc/build。
4. 独立实现审阅，修复复审，核对最终C文件与after一致。
5. 保存全部原runtime hash，确认任务idle，构建部署精确4450进程；真实UI归档终态失败记录、刷新已归档可见、恢复默认可见，正式origin/主区不变。
6. 只允许新增archive metadata，最终证据与边界报告、交用户验收。
