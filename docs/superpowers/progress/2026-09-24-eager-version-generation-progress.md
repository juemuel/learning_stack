# Eager Version Generation Progress

计划：[2026-09-24-eager-version-generation-plan.md](../plans/2026-09-24-eager-version-generation-plan.md)  
设计：[2026-09-24-eager-version-generation-design.md](../specs/2026-09-24-eager-version-generation-design.md)  
状态：`planned`（Task 0 进行中；暂停点 = Task 2 / 3 / 4 / 5）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 0 | 设计 spec + ROADMAP + 脚手架 | in-progress | — | `pnpm test -- tests/shared/eager-version-generation-docs.test.ts` | 文档契约测试驱动 |
| 1 | VersionPrefetchScheduler 预生成调度器 | not-started | — | — | 双路径纪律：HTTP fail-fast 不变 |
| 2 | 激活即冻结 + 预生成 v1 | not-started | — | — | 暂停点；slice-sa fork 用例重写 |
| 3 | 完成后锁外预生成下一版 | not-started | — | — | 暂停点；CourseLock 非重入 |
| 4 | 移除学习页懒生成与轮询 | not-started | — | — | 暂停点；not-started 手动自救入口 |
| 5 | 补偿扫描 + 全链验收 + 真实 provider | not-started | — | — | 暂停点/收口；真实 provider 硬门槛 |

验证命令：`pnpm test` / `pnpm typecheck` / `pnpm build`；真实 provider：`LEARNING_STUDIO_REAL_AI=1` + manual 用例。

## 执行记录

- 2026-09-24 开工前基线整理：工作树上发现前会话遗留的未提交改动（课程库展示 contract 阶段课程 + 行级 contractRevisionId，56 测试过、typecheck 0 错），作为独立提交 `ec2a7868` 固化，本切片以干净基线开工。
