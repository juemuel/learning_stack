# Eager Version Generation Progress

计划：[2026-09-24-eager-version-generation-plan.md](../plans/2026-09-24-eager-version-generation-plan.md)  
设计：[2026-09-24-eager-version-generation-design.md](../specs/2026-09-24-eager-version-generation-design.md)  
状态：`planned`（Task 0 进行中；暂停点 = Task 2 / 3 / 4 / 5）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 0 | 设计 spec + ROADMAP + 脚手架 | done | docs: define eager version generation flow | 文档契约 5/5 | — |
| 1 | VersionPrefetchScheduler 预生成调度器 | done | feat: add durable version prefetch scheduler | `pnpm test`（560 passed）+ typecheck 0 | 快照前置检查在调度器层；stale 防御网映射 failed(SYLLABUS_CHANGED) |
| 2 | 激活即冻结 + 预生成 v1 | done | feat: freeze activated syllabi and prefetch v1 | `pnpm test`（564 passed）+ typecheck 0 + build 绿 | 暂停点：待用户复核 |
| 3 | 完成后锁外预生成下一版 | done | feat: prefetch next version after completion | `pnpm test`（571 passed）+ typecheck 0 + build 绿 | 暂停点：待用户复核 |
| 4 | 移除学习页懒生成与轮询 | done | feat: remove lazy generation from learning pages | `pnpm test`×3 稳定（573 passed）+ typecheck 0 + build 绿 | 暂停点：待用户复核 |
| 5 | 补偿扫描 + 全链验收 + 真实 provider | not-started | — | — | 暂停点/收口；真实 provider 硬门槛 |

验证命令：`pnpm test` / `pnpm typecheck` / `pnpm build`；真实 provider：`LEARNING_STUDIO_REAL_AI=1` + manual 用例。

## 执行记录

- 2026-09-24 开工前基线整理：工作树上发现前会话遗留的未提交改动（课程库展示 contract 阶段课程 + 行级 contractRevisionId，56 测试过、typecheck 0 错），作为独立提交 `ec2a7868` 固化，本切片以干净基线开工。
- 2026-09-24 Task 0 done（fde07926）：设计 spec（supersede S-A fork 条款 + 新建课程出路 + 双路径纪律 + 手动自救入口全部写入）、ROADMAP 批次切换（Activity 切片真实验收挂起、与本切片 Task 5 合并执行）、文档契约测试 5 项（路径修 cwd 相对仓库根）。
- 2026-09-24 Task 1 done：GenerationService.trigger 重构为共享 resolveGeneration（options.requireProvider + expectedSyllabusRevisionId）；新增 schedulePrefetch 内部入口（persist-then-fail：Job 先落盘、provider 缺失由 attempt 以 AI_UNAVAILABLE 可见失败）；TriggerResult 增 created 标志与 stale 分支（HttpTriggerResult = Exclude<stale> 保持 HTTP 类型不变）。version-prefetch.ts：稳定 key `version-prefetch:<syl>:<bp>`、快照前置检查（生成完成后的重复调度回答 existing-snapshot 而非 same-key Job——resolveGeneration 内同键检查先于快照，HTTP 顺序保持逐字节不变）、stale → failed(SYLLABUS_CHANGED) 防御网、generationStatusForVersion 三段查询（succeeded/not-started/Job 态含 errorCode）。测试 7 项：调度/去重/快照复用/persist-then-fail/HTTP fail-fast 回归/状态三段/失败可见性。
- 2026-09-24 Task 2 done：三入口统一冻结（fineTune/generateOutlineFromContract/再激活在 current 存在时 409 SYLLABUS_LOCKED；旧 token 与并发败者均归冻结口径）；locked 语义改查 current（hasSnapshots 字段保留原口径，failclosed 测试断言已同步）；activate 重构为「锁内事务 → 锁外 scheduleFirstVersionAfterActivation」（覆盖新激活与 completed 重放两路径；调度失败仅 console.warn 不回滚）；ActivateSyllabusResult.firstVersionPrefetch 可选返回。涟漪收口：S-A fork 条款测试全部重写（syllabus-service/activate/routes/failclosed + slice-sa 全主链）；slice-sb 场景 4 与 generation-service 锁内重核测试按「用户路径冻结 + store 层模拟指针漂移验证防御网」重写，SYLLABUS_CHANGED 防御网保留。
- 2026-09-24 暂停点复核期间用户报障：激活后课程总览全显示「未生成」。根因 = Task 2 装配遗漏（计划文件清单含 app.ts 但未执行）：生产装配未注入 versionPrefetch，激活后 scheduleFirstVersionAfterActivation 静默返回 null。修复：GenerationService 提前构造 → GenerationBackedPrefetchScheduler 实例注入 SyllabusService；新增装配级回归测试 tests/acceptance/eager-version-generation.test.ts（激活 → firstVersionPrefetch=scheduled → 快照就位；provider 缺失 → 激活成功 + Job 以 AI_UNAVAILABLE 可见失败）。涟漪：预生成时序使旧「页面触发」测试错位，按新时序适配——slice-sa makeApp 补 Fake 版本生成器（否则激活后预生成经环境真实 provider 外呼，测试超时）+ afterAll 清理加 Windows 句柄重试；slice-sb 场景 2 重写为「激活已建 Job / 快照留存直接返回 / 业务身份唯一」、场景 5 崩溃残局从 v1 迁到 v2（v1 业务身份被预生成占用）、generation-routes fail-fast 用例改用 v2 验证（v1 已有预生成 Job 返回既有）。全量 569 passed（+5）。
- 用户报障课程的处置说明：该课为切片前激活的存量课程，装配修复后也不会回溯调度（激活时已过）；Task 5 启动补偿扫描负责此类课程的 v1 补调度。
- 2026-09-24 用户报障 2（解锁标签）：课程总览锁定徽标引用「第一个未完成版本」——全未完成时 v2–v12 全显「完成 v1 后解锁」，误导为完成 v1 即全部解锁。修复：标签改引用紧邻前序版本（v3←v2、v4←v3，链式逐级）；锁定条件不变（仍为存在任意更早未完成）。新增全未完成场景测试（v2←v1/v3←v2/v4←v3，仅 v2 指向 v1）；总览页过时文案同步（预生成语义）。
- 2026-09-24 Task 3 done：completeVersion 重构为 withinCompleteVersion（锁内：VERSION_INCOMPLETE 校验 → progress/session/review 钩子 → next 解析 → 返回 {result, sessionSnapshot, next}）→ 锁释放后 afterLock 回调（afterVersionCompleted seam，调度紧邻下一版；异常仅 console.warn 不回滚；next=null 不调度）。app.ts 注入 afterVersionCompleted → 同一 versionPrefetch 调度器（reason=version-completed）。测试：3 单元（锁外纪律 TrackedLock 验证、末版零调度、调度抛错不回滚）+ HTTP 全链验收（学完 v1 → v2 快照自动就位、v1 completed + v2 hasSnapshot 同屏可见）。
- 2026-09-24 Task 4 done：VersionLearningPage 删除 startGeneration 触发、pollJob 递归轮询与 retryGeneration（连同 generating 渲染分支、pollTimer ref）；无快照时一次性 versionStatuses 读取 → 按 generationStatus 四分支静态展示（后台生成中/失败含 errorCode/待恢复/未开始）+ 返回总览链接，error 分支保留 reload。学习页对 generation POST 与 Job 轮询零调用（测试断言 stats 双零）。versionStatuses 端点扩展：LearningService 注入 generationStatusFor（scheduler 状态查询），逐版本返回 generationStatus/generationJobId/generationErrorCode（快照优先 succeeded，无 Job 无快照=not-started）。CourseDetailPage：六态徽章（+生成中…/生成失败/待恢复）、失败重试（原 Job retry 端点）与 not-started 手动「开始生成」（幂等 POST；审批条件 4 自救入口）——均仅对未锁定版本显示。SyllabusCoursePage 的激活后微调入口随 Task 2 冻结已自然不可用。
