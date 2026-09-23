# Eager Version Generation 设计规范

日期：2026-09-24  
状态：已批准（计划 [2026-09-24-eager-version-generation-plan.md](../plans/2026-09-24-eager-version-generation-plan.md) 经两轮审批修订，审批条件 1–4 已并入）  
范围：Version 生成触发时序（懒 → 预生成）、大纲最终锁定语义、学习页职责削减、存量课程补偿  
supersede：[2026-09-02 S-A 设计 §5.6](./2026-09-02-learning-studio-slice-4-authoring-design.md) 的「无快照阶段允许 fork 微调并重新激活」条款；[2026-09-03 运行时设计](./2026-09-03-learning-studio-ai-first-version-runtime-design.md) 中「学习页触发生成」的实现口径（学习会话协议本身不变）。

## 1. 产品时序

**旧（superseded）**：大纲激活后无内容；用户进入学习页 → 页面 POST generation → 轮询 Job → 快照就位 → 建会话学习。

**新**：

1. **激活大纲 = 最终确认**。`activate` 成功后大纲立即冻结。
2. **激活后预生成第一个 Version**：激活事务提交并释放课程锁后，服务端调度 v1 的持久化 Generation Job（不等待 AI 完成，激活接口立即返回）。
3. **完成后预生成相邻下一个 Version**：`completeVersion` 完成 progress/session/review 落盘并释放课程锁后，调度紧邻的下一个 Version；`nextBlueprintId === null`（最后一个版本）时不调度。**不提前生成全部 Version。**
4. **学习页不触发 Generation Job、不轮询**：只读取已生成快照或一次性展示既有 Job 状态（生成中/失败/未开始），提示用户返回课程总览处理。

## 2. 激活即冻结（最终锁定语义）

- 激活前：Contract 草稿可自然语言修改、大纲草稿可 `fineTune`、可 `generateOutlineFromContract` 重新生成。
- 激活后：**三个修改入口统一 `SYLLABUS_LOCKED` 拒绝，不留侧门**——`fineTune`、再次 `activate`（含旧 token）、`generateOutlineFromContract`。
- `locked` 语义变更：从「存在 Version 快照」改为「存在已激活 current」。涟漪同步收口：`listAiCourses` 行、课程库卡片、各入口的 `SYLLABUS_LOCKED` 触发点都查 current 而非快照。

### 2.1 supersede S-A「无快照阶段 fork」条款（必答 ①）

2026-09-02 设计 §5.6 允许「无快照阶段 fork 微调并重新激活」。本规范 **supersede** 该条款，理由：冻结语义与预生成一致——激活后 v1 Job 立即创建，fork 会使在途 Job 以 `SYLLABUS_CHANGED` 报废，造成浪费与状态混乱。旧语义下的「无快照窗口期」在预生成模式下不再存在。

### 2.2 激活后发现大纲不合适的产品出路（必答 ②）

**新建课程**。现状「快照存在后本就不可改」，冻结只是关闭无快照窗口期，不削减长期能力；新课程创建流程（seed → Contract → 大纲）已足够轻量。

## 3. 预生成调度器（VersionPrefetchScheduler）

```ts
schedule({ courseId, syllabusRevisionId, blueprintId, reason }) → PrefetchResult
```

- 稳定幂等 key：`version-prefetch:<syllabusRevisionId>:<blueprintId>`；`reason` 只进日志与验收，不参与业务身份。
- 去重顺序：已有快照 → `existing-snapshot`（不建 Job）；同身份已有 Job → `existing-job`（复用，不重复执行）；否则创建 queued Job → `scheduled`。
- 同一 `(courseId, syllabusRevisionId, blueprintId)` 业务身份最多一个快照和一个可复用 Job（沿用既有 GenerationService 语义）。

### 3.1 双路径纪律（审批条件）

- **HTTP `POST /generation`**：保持 fail-fast——未配置 provider → 503 `AI_UNAVAILABLE`、**不建 Job**；幂等/retry/`SYLLABUS_CHANGED` 语义逐字节不变。
- **预生成内部**：走独立 persist-then-fail 入口——Job 先落盘，provider 缺失由执行 attempt 以可见的 `failed(AI_UNAVAILABLE)` 收场。两条路径不得共用同一入口。
- 调度失败不回滚已成功的大纲激活或 Version 完成；失败保留可见 Job 状态与可重试入口（重试走原 Job retry，不重建业务身份）。

## 4. 锁纪律

- 预生成调度必须在激活/完成操作**释放 `CourseLock` 之后**调用；`completeVersion` 锁内不得进入 GenerationService（CourseLock 非重入，会死锁）。
- Review 分轨钩子继续在 Version 完成事务（锁内）执行；预生成调度是主线提交后的独立动作，不阻塞、不回滚复习项创建。
- 同 key 激活重放的 early-return（completed 事件幂等返回）路径同样经过锁外幂等调度或携带既有 Job 结果返回。

## 5. 学习页与课程状态

- `VersionLearningPage`：删除首次生成触发与 `pollJob` 轮询链；无快照时一次性读取版本状态——`queued/running` 显示「后台生成中」、`failed` 显示原因与返回入口、`not-started` 显示「尚未开始生成」并返回课程总览。页面自身绝不自动触发。
- 课程总览（CourseDetailPage）：逐版本展示 `not-started / queued / running / succeeded / failed / recovery-required`；对 `not-started` 且无 Job 的版本提供手动「开始生成」入口（走 scheduler 幂等调度，属**用户显式操作**——审批条件 4：运行期 scheduler 在建 Job 前崩溃的课程，用户不需重启即可自救；幂等：再点不建第二个 Job）。
- 大纲页（SyllabusCoursePage）：激活后显示 v1 预生成状态；删除激活后微调入口。

## 6. 存量课程补偿

启动恢复在既有 generation recovery 之后执行一次性补偿扫描：每门当前激活大纲，若首版本无快照、无同身份 Job，则调用 scheduler 补调度；已有失败 Job 只保留状态，不自动无限重试。扫描幂等、不覆盖已有快照。

## 7. 成本与限制（明示）

激活即预生成意味着**每门课激活即消耗一次真实生成**（即使用户从不学习）——这是产品取舍。真实 provider 验收为收口硬门槛（本切片不改提示词，但改生成触发时序）。

## 8. 验收口径

见计划 [Verification Gates](../plans/2026-09-24-eager-version-generation-plan.md)（8 条：冻结双入口拒绝、单一业务身份 Job、先落盘后锁外调度、学习页零 POST 零轮询、原 Job 重试、补偿与手动自救、HTTP 语义不变、全量门禁 + 真实 provider）。
