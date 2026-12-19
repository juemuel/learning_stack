# Eager Version Generation Progress

计划：[2026-09-24-eager-version-generation-plan.md](../plans/2026-09-24-eager-version-generation-plan.md)  
设计：[2026-09-24-eager-version-generation-design.md](../specs/2026-09-24-eager-version-generation-design.md)  
状态：`done`（Task 0–5 全部完成；2026-12-20 Task 5 收口，真实 provider 主链验收 6/6）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 0 | 设计 spec + ROADMAP + 脚手架 | done | docs: define eager version generation flow | 文档契约 5/5 | — |
| 1 | VersionPrefetchScheduler 预生成调度器 | done | feat: add durable version prefetch scheduler | `pnpm test`（560 passed）+ typecheck 0 | 快照前置检查在调度器层；stale 防御网映射 failed(SYLLABUS_CHANGED) |
| 2 | 激活即冻结 + 预生成 v1 | done | feat: freeze activated syllabi and prefetch v1 | `pnpm test`（564 passed）+ typecheck 0 + build 绿 | 暂停点：待用户复核 |
| 3 | 完成后锁外预生成下一版 | done | feat: prefetch next version after completion | `pnpm test`（571 passed）+ typecheck 0 + build 绿 | 暂停点：待用户复核 |
| 4 | 移除学习页懒生成与轮询 | done | feat: remove lazy generation from learning pages | `pnpm test`×3 稳定（573 passed）+ typecheck 0 + build 绿 | 暂停点：待用户复核 |
| 5 | 补偿扫描 + 全链验收 + 真实 provider | done | feat: eager startup compensation scan（7dee4b61）；验收脚本 test: modernize real-provider mainchain acceptance（6bca0f38） | 单元 6 例 + 装配 4 例；全量门禁；真实 provider 主链验收 6/6（2026-12-20 第 5 轮） | 收口。验收暴露两处整版路径生成可靠性问题并已修复（acaaed97）；另有四项未修复发现与覆盖限制，见 2026-12-20 记录 |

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
- 2026-12-20 Task 5 done（7dee4b61）：启动补偿扫描。`VersionPrefetchScheduler.startupCompensation` 在 generation 恢复之后、开始监听之前对每门课程执行一次：已激活课程的首版本既无快照也无同身份 Job 才补调度；已有 Job（含 failed）只保留状态、不自动重试；已有快照不覆盖；未激活课程跳过；只处理 `version-snapshot` 运行模式（`adaptive-activity` 不走版本预生成，启动恢复由 `recoverAdaptiveRuntime` 负责）。单门课程的读取或调度失败只记日志，不阻塞启动与其他课程。README 新增「版本生成时序」一节（含补偿规则与成本提示）。测试：单元 6 例（补建且幂等 / 进行中 Job 只保留 / 失败 Job 不重试 / 未激活与 adaptive 不补 / 大纲包读不回来 / `current.json` 损坏隔离）+ 装配 4 例（`tests/acceptance/eager-version-generation.test.ts`：冷启动即补建 v1；失败 Job 冷启动不重试、配置 provider 后课程级重试成功；大纲包读不回来不阻塞启动；总览页手动「开始生成」幂等）。范围说明（同日清点）：按上述规则，现有三个运行时都没有可补调度的对象——正式运行时 `.learning-studio/cfa-adaptive` 的 6 门已激活课程全部是 `adaptive-activity`；旧运行时 `.learning-studio` 的 3 门 version-snapshot 课程 v1 均已有快照；验收运行时里唯一缺快照的是死课 `c3a2ce4eedb170522`，它已有 failed Job（只保留不重试）。即补偿逻辑目前由单元与装配测试证明，真实运行时尚无实际补调度样本。
- 2026-12-20 验收脚本现代化（6bca0f38）：`tests/manual/real-provider-mainchain.test.ts` 原先用 legacy shim（`POST /api/authoring/syllabus/generate {userBrief}`）建课——该入口产出「临时大纲 + 未批准 Contract Draft」，版本生成会永久失败于 `CONTRACT_NOT_APPROVED`（第 1 轮实测，浪费一次大纲生成；死课 `c3a2ce4eedb170522` 留在隔离运行时作证据）。改为正式路径：contract/generate（幂等键，续跑 409 = 复用）→ approve → syllabus/generate（409 SYLLABUS_LOCKED = 复用）→ activate。续跑安全：每轮对同一固定运行时 `apps/learning-studio/.real-acceptance-runtime`（gitignored）续跑，已有快照 / Job / 复习项一律复用，不重复付费；大纲生成的 503 带退避有界重试。用例 2–5 依赖 9 月的存量夹具，缺夹具时带原因 skip。新增零费用彩排模式（`LEARNING_STUDIO_REAL_AI=rehearsal`：假生成器 + 临时运行时，验证脚本自身；`LEARNING_STUDIO_REHEARSAL_ROOT` 可对同一目录复跑验证续跑判定）。原「咖啡课复习分轨」用例改为如实记录存量事实（咖啡课 v1 完成于 2026-09-15，早于复习轨道，不派生复习项，三个入口如实为空）；复习项派生断言迁到本次运行内新建的课程。「完成即调度 v2」的断言对续跑状态如实区分：上一轮真实生成失败留下的 failed Job 被原样复用，不假设是全新 Job。
- 2026-12-20 真实 provider 主链验收：共 5 轮、10 次付费调用；每轮日志先经密钥泄漏检查（leaked = 0）。新建课程走正式路径（course `cb71f643b02d390a8`，大纲 3 个版本）。

| 轮 | 结果 | 付费调用 | 说明 |
|---|---|---|---|
| 1 | 4/6 | 2（contract + outline，死课） | 新课经 shim 创建 → v1 Job `CONTRACT_NOT_APPROVED`、retry 409；咖啡课复习用例与存量事实不符 |
| 2 | 5/6 | 3（contract + outline + v1 尝试） | 时序全部走通；v1 生成 `SCHEMA_FAILED`「输出缺少 activities/questions 数组」，当时没有任何原文或形状信息，无从定位 |
| 3 | 5/6 | 1（v1 尝试） | v1 生成 `SCHEMA_FAILED`：`questions.N.knowledgePointIds.0` 不匹配 stableId（模型把中文知识点名写进 id） |
| 4 | 5/6 | 3（v1 成功 + 判定 1 次 + v2 尝试） | **v1 首次真实生成成功**（`snap-3dccf66ec6ff4167`，142s）；学习页零触发、完成即建 v2 Job 均通过；v2 被 `QUALITY_GATE_FAILED`（边界禁用词命中）误拒 |
| 5 | **6/6** | 1（v2 成功） | v2 `snap-ac24f0e71f944d6f`（110s）；终态与复习轨道断言通过 |

- 2026-12-20 验收暴露并修复（acaaed97；两处都是生成可靠性，不是教学风格实验，用户可否决）：
  - G1 `knowledgePointIds` 的 id 规则缺失：整版路径 `version-content` 提示词的 id 格式规则只列了 blockId / bindingId / questionId / choice.id，而 schema 对 `knowledgePointIds` 同样强制 stableId；逐 Activity 路径早已声明「所有稳定 ID 包括 knowledgePointIds」。修复：accepted 与 development 两份内置包同步补规则（先例 `7c3ccb9b`），oracle 夹具按同一先例镜像（`committed-original-bundles.json` / `committed-requests.json` 各 2 处，守卫测试未改），补契约测试防回归。真实产物验证：v1 / v2 的知识点 id 为 `v1-kp-1`…`v2-kp-4`。
  - 生成失败诊断：`INVALID_RESPONSE` 现带形状与规模（顶层键 / 字符数 / finish_reason），不含模型正文——第 2 轮的失败无法定位，正是因为没有任何原文或形状信息。
  - G5 整版质量门检查 5 误报：`bannedTerms` = blueprint.boundaries 全部条目，逐字 `includes`；真实大纲把边界写成规则句（「日食观测具有潜在的眼部伤害风险，本课程仅作原理科普，不提供任何实际裸眼观测或仪器使用指导。」），生成内容把它作为安全提示整句复述是遵守边界，却被判越界。设计口径是「边界不被越界」。修复（`generation/disclaimer.ts`）：句子式条目（含句读）在被整句复述为声明时豁免——所在文本不带引号、出现位置之前是句读或文本边界、之后是句读 / 文本边界或条目自身以句末标点收尾、其前无反转引导（并非 / 不对 / 违反…）；词条式边界保持逐字严格。同一提交把 10-11「排除项否定声明误报」的窄豁免移植到整版门检查 5b（仅 prose 段落与 summary 要点），两门共用 `exemptProhibition`（adaptive 门改为引用共享实现，行为不变）。说明：第 5 轮成功的 v2 输出本身没有复述边界句，豁免分支在真实样本上未被触发，目前由单元测试覆盖。
- 2026-12-20 未修复的发现（已登记 ROADMAP 待议池）：
  - G2 `contentPolicy.requiredSections` 语义未定义：契约提示词 schema 没有说明「section」是什么，真实模型填了主题名（本课 = 月相变化 / 日食月食 / 四季成因），而它是每个版本都必须覆盖的硬约束。真实证据：v2 出现「月相变化回顾」「四季成因预告」两个纯为满足覆盖的 content-read 活动。逐 Activity 路径把必需章节限定在首槽，问题较轻。
  - G3 legacy shim 可创建能激活、却永远无法生成版本的课（API 调用方才会踩到；UI 只走正式路径）。
  - G4 第 2 轮的首次真实失败（「缺少 activities/questions 数组」）原因仍不明；诊断已就位，下次复现即可定位。
  - G6 整版输出的题目全部 `reviewable:false`（v1 四题、v2 六题无一例外）：提示词对 `reviewable` 没有任何引导，真实课程的复习轨道在该路径上得不到复习项。第 5 轮的复习断言因此只在零项情形下成立（pending = 0、错题本 404 `REVIEW_QUEUE_EMPTY`），非零派生仍只由 Fake 测试覆盖。
- 2026-12-20 覆盖限制与成本：锚点题 / aiEnhance 简答在该真实版本中为 0（见 [Activity 教学页 progress](./2026-09-22-activity-teaching-page-progress.md)）；每次 eager 激活固定消耗一次真实 v1 生成，每次版本完成消耗一次下一版生成；验收运行时保留两份真实快照与死课作证据。门禁：typecheck 0、build 绿、全量 179 文件 / 1658 用例通过、6 跳过（均为付费 manual 用例）。
