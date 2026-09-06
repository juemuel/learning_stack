# S-B 设计与实施规划 —— Version 内容生成与学习页底座

日期：2026-09-05
状态：**生效**（A–D 已复核；SB-1..SB-3 已验收；四项决策已落档见文末裁定记录；SB-4 起继续逐任务 TDD，保留 UI 审批暂停点）
前置：S-A 已验收收口（ec1e6de0）；Task 19–23 维持暂停；术语与流程以 AI-first spec（批准基线 52fefc19）§6/§7/§8/§9/§14 为准。

**硬约束（本轮确认）**：① 不恢复手工编排/地图编辑器/发布记录主线；② 用户只审阅大纲，生成内容过机器质量门后直接进入学习端；③ 术语只用 SyllabusRevision / VersionBlueprint / VersionSnapshot / Activity / ContentBlock / Question·QuestionBinding / LearningSession（spec 中 GeneratedVersionSnapshot 在本切片简称 VersionSnapshot，同一概念）；④ 生成失败不得污染已保存快照，同幂等键重放返回原结果；⑤ MVP 无个性化分支/自适应难度/人工内容编辑器/完整复习系统；⑥ Fake 先行，真实 provider 仅 OpenAI 兼容接口，key 不入仓库不进聊天。

---

## A. 复用盘点（S-A 已落位 → S-B 直接复用）

| S-A 资产 | 位置 | S-B 复用方式 |
|---|---|---|
| `AIGateway` / `HttpAIGateway` / `AIGatewayError`（OpenAI 兼容、SSRF 守卫、固定 IP 直连、拒重定向） | `modules/ai/ai-gateway.ts` | OneShotVersionGenerator 的唯一外呼通道；新增 `completeJson()` 语义（复用 `complete`，上层解析）不改动网关本体 |
| 生成器装配模式 `createOutlineGeneratorFromEnv`（未配置 → null → 受控 503，Fake 仅显式注入） | `modules/syllabus/outline-provider.ts` | 同构复制为 Version 生成器装配；`VersionGeneratorStrategy` seam |
| `FakeOutlineGenerator` 确定性模式 | `modules/syllabus/outline-generator.ts` | `FakeVersionGenerator`：按 blueprint 合成确定性的 Activity/ContentBlock/Question 全结构（质量门必过的最小合法快照） |
| 课程级锁 `CourseLock`（与 authoring/syllabus 共享实例） | `modules/authoring/course-lock.ts` | 生成最终提交、LearningSession 创建/写入共用同一把锁；rename 前锁内重核 current syllabus（spec §9.2） |
| `EventLog`（三状态两阶段、末行截断隔离 `repairTruncatedTail`） | `modules/authoring/event-log.ts` | generation attempt 事件（`RuntimeAction` 再加宽 `"version-generate"`），started 带 businessIdentity + attemptNo |
| 原子包写入模式（`.activating-`/临时目录 → 校验 → rename、实际字节 sha256） | `modules/syllabus/syllabus-store.ts` | 同构落地 `.generating-` 快照包写入：`versions/<courseId>/<syllabusRevisionId>/<blueprintId>/snap-<id>/{manifest,content,questions}.json` |
| 快照探针 `hasAnySnapshot`（只认含非空 `metadata.snapshotId` 的 manifest；fail-closed） | 同上 | SYLLABUS_LOCKED 判定直接复用；S-B 生成首个快照后大纲自动锁定（S-A 语义闭环） |
| 幂等与启动恢复骨架（started/completed/aborted、`startupRecovery`、孤儿 sweep、quarantine） | `modules/syllabus/syllabus-service.ts` | 新增 `modules/generation/` 复用同一 EventLog 与恢复次序：queued 自动续跑、running 对账（manifest 身份+完整性）、started 未决 aborted |
| `integrity`/`runSyllabusIntegrity` 模式 | 同上 | 扩展完整性检查覆盖快照 manifest 与 questions 引用（spec §14.4） |
| HTTP 层惯例（zod 请求体、`AuthoringError`+`guard`、`Idempotency-Key` 提取、`{envelope}` 信封） | `modules/*/routes.ts` | generation / learning 路由直接沿用 |
| web client / 页面惯例（typed client、意图签名幂等 key、错误分派表、`.syllabus-course` 级样式作用域） | `src/web/*` | learning client 与学习页沿用；大纲页「开始 {id}」从禁用解锁 |
| 错误码扩展点 | `shared/api-contracts.ts` | 追加 SCHEMA_FAILED / QUALITY_GATE_FAILED / ID_CONFLICT / GENERATION_IN_PROGRESS / JOB_NOT_FOUND / RECOVERY_REQUIRED / SESSION_CONFLICT 等（见 B.8） |

**新增模块**（S-B 唯一新增层，遵循 modular-monolith）：
- `modules/generation/`：strategy、oneshot/fake 生成器、quality-gate、job store/runner、generation-service、generation-routes；
- `modules/learning/`：learning-store（LearningSession/attempt/version 完成记录）、learning-service、learning-routes；
- `shared/version-contracts.ts`：VersionSnapshot/Activity/ContentBlock/Question/QuestionBinding/LearningSession 契约（spec §7/§8 逐字段）。

---

## B. S-B spec

### B.1 生成请求与触发（spec §6.1/§14.3）

- 触发点唯一：学习端对**当前最早未完成**的 VersionBlueprint 点击「开始 Vn」，且该业务身份尚无已留存快照。已留存 → 直接进入学习，永不重新生成。
- `POST /api/courses/:courseId/versions/:blueprintId/generation`（必带 Idempotency-Key）→ **Job 先持久化（queued）再返回 `202 { jobId }`**。
  - 业务身份 = `courseId + syllabusRevisionId + versionBlueprintId`（请求开始时固定为当时 current 指针）；Job 生命周期内不变。
  - 同 key 同 body 重放 → 返回原 Job 与当前状态；同 key 异 body → 409 IDEMPOTENCY_KEY_REUSED；
  - 不同 key、相同业务身份 → 返回在途 Job（GENERATION_IN_PROGRESS 语义，**不并行生成两个 Vn**）；
  - blueprintId 不属于当前大纲 → 404 VERSION_NOT_FOUND（新错误码）。
- `GET /api/courses/:courseId/generation-jobs/:jobId` → 状态查询（queued/running/succeeded/failed/recovery-required + 结构化 errorCode/retryable + snapshotId 当 succeeded）。
- `POST /api/courses/:courseId/generation-jobs/:jobId/retry`（**retry 用自己的新幂等键**，不用原 generate 键）→ 恢复原 Job：attemptNo+1、新 eventId。仅当 (a) 无 durable mutation 且事件 aborted、或 (b) failed(retryable) 时允许；recovery-required 拒绝。

### B.2 Job 模型（spec §9.1/§9.5）

- 存储：`.learning-studio/authoring/jobs.jsonl`（append-only；每行 = Job 记录快照；同 jobId 以最后一行为准）。Job 字段：`jobId`、`courseId`、`syllabusRevisionId`、`blueprintId`、`status`、`attempts[]`（每个 attempt：`attemptNo/eventId/key/requestHash/startedAt/finishedAt/errorCode?`）、`snapshotId?`、`createdAt/updatedAt`。
- 状态机（MVP 无取消）：`queued → running → succeeded | failed | recovery-required`；`failed(retryable) --显式 retry--> queued`。
- attempt 事件写入共享 EventLog：`action:"version-generate"` 的 started（含 attemptNo/eventId/key/requestHash/businessIdentity）→ durable mutation（快照 rename）→ completed/aborted。
- **执行**（进程内异步 runner，MVP 无独立队列服务）：取 Job → appendStarted → 锁外调用生成器（网络慢操作）→ **最终提交在课程级锁内**：① 重核 `current.syllabusRevisionId` 与业务身份一致（不一致 → 丢弃临时包、Job failed(SYLLABUS_CHANGED, retryable:false)、事件 aborted）；② 一致 → 质量门（见 B.4）→ 快照整体原子落盘 → Job succeeded → completed。

### B.3 VersionSnapshot（spec §7/§14.2，术语按本轮约定）

存储：`versions/<courseId>/<syllabusRevisionId>/<blueprintId>/snap-<id>/`；`snapshotId = "snap-" + 16 hex`（沿用 S-A id 属性：不透明/不可变/路径安全）。

```ts
// shared/version-contracts.ts（要点；zod schema 为单一事实源。
// v2 修订：manifest 为嵌套结构——schemaVersion 在顶层，spec §7.1 字段 1:1 收进 metadata，
// 与 syllabus manifest 同构；hasAnySnapshot/hasSnapshotAt 探针以 metadata.snapshotId 为「已提交」标志。）
interface VersionSnapshotManifest {   // manifest.json
  schemaVersion: 1;
  metadata: {                         // spec §7.1 metadata 字段 1:1
    snapshotId: string;               // "snap-" + 16 hex（唯一内容读取键，§7.1）
    courseId: string;
    syllabusRevisionId: string;
    versionBlueprintId: string;
    generatorStrategy: string;        // "one-shot-v1" | "fake-v1"
    generatedAt: string;
    validation: { status: "valid"; gateVersion: string; checkedAt: string };
    summaryForNextVersion: string;
  };
  /** 最终成功 attempt 的身份（spec §9.2：manifest 绑定成功 attempt，非第一次 started） */
  attempt: { attemptNo: number; eventId: string; key: string; requestHash: string };
  contentSha256: string;              // content.json 实际字节
  questionsSha256: string;            // questions.json 实际字节
}
interface VersionSnapshotContent { activities: Activity[] }          // content.json
interface QuestionSet { questions: Question[] }                      // questions.json（语义独立、随快照留存）

interface Activity {
  id: string; title: string; kind: string; purpose: string;
  contentBlocks: ContentBlock[];
  questionBindings: QuestionBinding[];
  completionRule:
    | { type: "required-questions-correct" }
    | { type: "content-read" }
    | { type: "review-checkpoint" };
}
interface QuestionBinding {
  bindingId: string; questionId: string;
  placement: "activity-end" | { anchorBlockId: string };
  required: boolean; order: number;
}
type Question = QuestionCommon & QuestionVariant;
interface QuestionCommon { id: string; prompt: string; feedback: { correct: string; incorrect: string }; knowledgePointIds: string[]; reviewable: boolean }
type QuestionVariant =
  | { type: "single-choice"; choices: { id: string; text: string }[]; correctChoiceId: string }
  | { type: "multiple-choice"; choices: { id: string; text: string }[]; correctChoiceIds: string[] }
  | { type: "short-answer"; accepted: { normalize: "trim" | "trim-lower" | "none"; values: string[] }; aiEnhanceFeedback: boolean }
  | { type: "self-check"; rubric: string[] }
  | { type: "recall-prompt"; hints: string[] };
```

- ContentBlock：公共 11 类（heading/prose/list/table/callout/quote/code/formula/image/summary/divider，封闭判别联合，`blockId` 稳定）+ 领域类型注册表（kana-grid/vocabulary-grid/grammar-pattern/dialogue-table/reading-passage/formula-example/ethics-scenario/case-study/rationality-warning/experiment）。MVP 先启用公共类 + `reading-passage`/`dialogue-table`/`kana-grid`/`vocabulary-grid`/`grammar-pattern` 五个领域类，注册表可扩展。
- 结构自洽（生成器与质量门共同强制，spec §7.2/§7.5/§9.8#2）：含 `required:true` binding 的 Activity 必须 `required-questions-correct` 且必做 binding 只能引用 rule 判定题（single/multiple/short-answer）；`content-read`/`review-checkpoint` 只能挂可选题；`anchorBlockId` 必须指向本 Activity 内已有 blockId；questionId 必须落在本快照 questions.json。

### B.4 机器质量门（spec §9.8；MVP 范围显式收窄）

`gateVersion = "sb-mvp-1"`，全部**确定性检查**（AI 复核留待后续 gateVersion 升级）：

| # | 检查 | MVP 实现 |
|---|---|---|
| 1 | Schema 与引用完整性 | zod 全量校验；binding.questionId ∈ questions.json；anchorBlockId ∈ 本 Activity blocks |
| 2 | 结构关系一致性 | B.3 自洽规则全查 |
| 3 | 内容与答案一致性 | **MVP 降级**：仅校验 rule 题答案载荷存在且 choices 无重复 id、short-answer accepted.values 非空；语义级启发式 + AI 复核留待后续版本 |
| 4 | teachingNorms 满足 | 必备内容集 ⊆ 出现的 activity kind/block 覆盖（按 section 关键词匹配）；单次负载上限做上限校验（词汇卡/语法点数量 ≤ norms 上限） |
| 5 | 边界 | blueprint.boundaries 各项非空字符串进入 prompt 约束；门内做禁用词表校验（MVP：空词表=通过，结构就位） |
| 6 | 高风险领域规则 | **MVP 不实现**（注册表留接口） |
| 7 | summary 可生成 | summaryForNextVersion 非空且 ≤ 上限 |

任一不过 → 不落盘，Job failed(SCHEMA_FAILED / QUALITY_GATE_FAILED, retryable) → 模型有限重试（同 Job 内 ≤2 次新 attempt，ID 冲突不得静默重排）。

### B.5 LearningSession 与学习端点（spec §8/§14.3/§14.4）

- `POST /api/learning/sessions`（Idempotency-Key）→ 服务端四重校验：① 请求快照属当前大纲（manifest.syllabusRevisionId = current）；② 目标 = 当前最早未完成 Version；③ 该 Version 未 completed；④ 同一（学习者, snapshot, mainline）至多一个未结束会话——**MVP 决策（需批准的偏离）**：学习记录用文件存储 `learning/sessions/<sessionId>.json`（原子写）+ 课程级锁串行化 + 会话创建幂等键重放，**SQLite 唯一约束延后**到多学习者/并发需求出现（spec §8.3 的 SQLite 条款挂起，单机单学习者 MVP 由锁+幂等保证同一不变式）。并发重复创建 → 幂等恢复已有进行中会话（不产生双会话）。
- `GET /api/courses/:courseId/versions/:blueprintId/snapshot` → 学习 DTO：**永不返回答案与判定细节**（rule 题剥离 correctChoiceId/correctChoiceIds/accepted；self-check rubric、recall-prompt hints 保留）。
- `POST /api/learning/sessions/:sessionId/activities/:activityId/complete`：content-read/review-checkpoint 类（携带确认动作）；归属校验 session→snapshot→activity。
- `POST /api/learning/sessions/:sessionId/question-bindings/:bindingId/attempts`：提交答案 → **服务端判定**（single/multiple 全等；short-answer 按 normalize 规则；self-check/recall-prompt 记录自评不判对错）→ 返回该次结果与 feedback；required 全对即该 Activity 达成。
- `POST /api/learning/sessions/:sessionId/complete-version`：**服务端推导**快照内全部 Activity completionRule 达标才写版本完成记录并解锁下一版本；未达标 → 409 VERSION_INCOMPLETE。
- 完成记录与主线进度存 `learning/progress/<courseId>.json`（completedBlueprintIds + per-version 完成时间），「最早未完成」由它 + 当前大纲 blueprint 顺序推导。

### B.6 重启恢复（spec §9.5）

`modules/generation` 的 `startupGenerationRecovery()` 并入 app 启动序列（authoring → syllabus → generation）：
1. queued Job → 重新入列自动续跑；
2. running Job：读其最终 attempt 事件 + 快照目录——manifest 身份（attemptNo/eventId/key/requestHash/businessIdentity）全匹配 + sha 完整性通过 → 补 completed、Job succeeded；事件 aborted/无 manifest → 清 `.generating-*` 临时目录、attempt aborted、Job failed(retryable)；身份不符/损坏 → Job recovery-required（拒绝 retry，快照包 quarantine），交运维依日志裁决；
3. 孤儿 `.generating-*` 目录清理（复用 S-A sweep 模式）。

### B.7 错误码（追加到 `AuthoringErrorCode`）

`VERSION_NOT_FOUND`（404）、`GENERATION_IN_PROGRESS`（409，同身份在途）、`JOB_NOT_FOUND`（404）、`SCHEMA_FAILED`（502，retryable）、`QUALITY_GATE_FAILED`（502，retryable）、`ID_CONFLICT`（502，retryable）、`RECOVERY_REQUIRED`（409，不可 retry）、`SESSION_CONFLICT`（409，已有进行中会话——幂等恢复后不抛）、`VERSION_INCOMPLETE`（409）、`VERSION_LOCKED`（409，已完成版本仅复习入口）。`SYLLABUS_CHANGED` 沿用（生成场景 retryable:false）。

### B.8 验收场景（S-B acceptance gate）

1. **生成主链**：开始 V1 → 202+jobId（Job 先落盘）→ 轮询至 succeeded → 磁盘快照布局 + manifest 绑定成功 attempt + 质量门证据 → 创建 LearningSession → 答题/完成 Activity → complete-version 成功 → 「开始 V2」解锁；V1 重入被拒（已完成仅历史入口）。
2. **幂等与并发**：同 key 重放返回原 Job/原快照；不同 key 同身份复用在途 Job；完成后的业务身份再 generate → 直接返回既有快照（永不重新生成）。
3. **失败与重试**：Fake 注入失败 → failed(retryable) → 显式 retry（新键）→ attemptNo+1 成功；失败过程不留半包（临时目录清理）；质量门失败样本 → SCHEMA/QUALITY_GATE 且不落盘。
4. **锁内重核**：生成运行中大纲指针变化（无快照阶段）→ Job failed(SYLLABUS_CHANGED)、临时包丢弃、原大纲有效。
5. **崩溃恢复**：running + 已落盘快照 + completed 缺失 → 冷启动补 completed、Job succeeded、幂等重放返回原快照；running 无 manifest → aborted + failed(retryable)；损坏 manifest → recovery-required + quarantine。
6. **学习端安全**：学习 DTO 不含任何答案字段；attempt 归属校验拒绝跨会话/跨快照提交；未达标 complete-version 被拒。
7. **重启后学习态**：进行中 LearningSession 冷启动可恢复（lastActivityId 断点），进度与完成记录不丢。

---

## C. UI 三件套（学习页流程 / 原型 / 实现步骤）

### C.1 学习页流程（spec §3.1 步骤 7–9 的 UI 化）

```text
大纲页（已激活）                      学习页 /learn/courses/:courseId/versions/:blueprintId
┌──────────────────────┐   点击「开始 v1」    ┌────────────────────────────────────┐
│ 学习路线               │ ─────────────────► │ ① 无快照：POST generation → 202      │
│ [开始 v1]（S-A 禁用）   │                    │    「正在生成 v1…」+ 轮询 job 状态    │
│ [开始 v2] 保持禁用      │                    │   失败 → 受控错误 + 重试（retry 键）  │
└──────────────────────┘                     │ ② succeeded：POST learning/sessions  │
                                             │    → 渲染 Activity 流（workbook 布局）│
                                             │ ③ 进行中重入：恢复 lastActivityId     │
                                             │ ④ 全 Activity 达标 → 完成页 → 返回大纲 │
                                             │    （v2 解锁；大纲页此时已锁定）       │
                                             └────────────────────────────────────┘
```

入口顺带调整：课程库 AI 行「打开大纲」保留；学习端目录列出 kind:"new" 课程（S-A 留给 S-C 的项，提前到本切片：`/learn/courses` 出现 AI 课程行，仅已完成/进行中的可见入口，未生成版本前点进大纲页只读）。

### C.2 原型（桌面 ≥768 / 移动 ≤560；沿用既有断点与作用域惯例）

```text
桌面（内容列 max 760px，学习页专属作用域 .version-learning）：
┌ header ───────────────────────────────────────────┐
│ <h1> {blueprint.title}   <p meta>v1 · 课程：{课程名} │
│ [生成中面板 role=status]：正在生成 v1 …（轮询中）     │
│ [错误面板 role=alert]：受控文案 + [重试生成]          │
│ ── 会话建立后 ──                                    │
│ 进度条：Activity 2/5                                │
│ ┌ Activity 卡片（.course-list 卡片体系复用）┐        │
│ │ <h2> {activity.title} <span muted>{id}   │        │
│ │ <p purpose>                              │        │
│ │ ContentBlock 流：prose/list/kana-grid/…   │        │
│ │ 题目区（activity-end）：题干 + 选项/输入    │        │
│ │   提交 → 服务端判定 → 即时反馈（correct/    │        │
│ │   incorrect 文案，来自 Question.feedback） │        │
│ │ 完成动作：[继续]（content-read）/           │        │
│ │   [完成检查点]（review-checkpoint）/        │        │
│ │   必做题全对自动达成                        │        │
│ └──────────────────────────────────────────┘        │
│ 版本完成页：{title} 已完成 → [返回课程大纲]           │
移动 ≤560：单列；选项纵向全宽（≥44px 触控）；题干/反馈块全宽。
```

断言要点（写进测试）：学习 DTO 渲染不含任何答案字段；必做题未全对时「继续」不推进完成态；错误态文案不暴露 jobId 内部细节之外还须可重试；重入恢复到 lastActivityId。

### C.3 实现步骤

1. 学习 client（`learning-client.ts`：startGeneration/pollJob/createSession/getLearningSnapshot/completeActivity/submitAttempt/completeVersion）+ 测试；
2. 大纲页「开始 {id}」解锁（仅最早未完成且无快照或已有快照可进入；其余保持禁用）+ 跳转 → **UI 暂停点 #A**；
3. 学习页（生成等待/错误重试/Activity 流渲染/答题与反馈/完成页）+ 测试 → **UI 暂停点 #B**（截图含 390px viewport-only，IHDR 像素校验）。

---

## D. 逐任务 TDD 实施计划（14 任务；确认本规划后按 S-A 惯例先出全码级 plan 或直接逐任务实施，二者择一）

| 任务 | 交付 | 关键测试面 |
|---|---|---|
| SB-1 | `shared/version-contracts.ts` + zod schema + 错误码扩展 + ids（snap-） | schema 正/反例、自洽规则校验器 |
| SB-2 | `modules/generation/version-store.ts`（`.generating-` 原子包、读取、孤儿/完整性、`hasSnapshotAt`） | 原子性、sha、不可变、损坏 fail-closed |
| SB-3 | `modules/generation/quality-gate.ts`（B.4 七项 MVP 范围） | 每项检查正/反例；gateVersion 标记 |
| SB-4 | `VersionGeneratorStrategy` + `OneShotVersionGenerator`（AIGateway，结构化 JSON 输出过 schema）+ `FakeVersionGenerator` + env 装配 | prompt 携带 blueprint+norms+previous summaries；非法输出→SCHEMA_FAILED；Fake 确定性 |
| SB-5 | `modules/generation/job-store.ts`（jobs.jsonl、attempt 追加、状态机迁移校验） | 先落盘再 202、状态非法迁移拒绝、重放读回 |
| SB-6 | `generation-service.ts`（trigger/retry/status、身份复用、锁内重核、质量门接线、startupGenerationRecovery） | B.8 场景 2/3/4/5 全覆盖（含并发同身份） |
| SB-7 | generation 路由 + app.ts 接线（共享锁/事件；启动序列追加） | 202 语义、错误码映射、回归 authoring/syllabus 全绿 |
| SB-8 | `modules/learning/learning-store.ts` + progress（sessions/progress 原子写） | 幂等恢复会话、断点字段、完成记录 |
| SB-9 | `learning-service.ts`（四重校验建会话、attempt 服务端判定、Activity 达成推导、complete-version 全量推导） | B.8 场景 1/6/7 + 跨会话归属拒绝 |
| SB-10 | learning 路由（学习 DTO 剥答案） | DTO 快照断言无答案字段 |
| SB-11 | web `learning-client.ts` + 大纲页「开始」解锁 + 学习端目录列 AI 课程 → **UI 暂停点 #A** | client stub 测试；大纲页测试更新 |
| SB-12 | 学习页（生成等待/重试/Activity 流/答题反馈/断点恢复/完成页）→ **UI 暂停点 #B**（截图归档，390 用 IHDR 校验） | C.2 断言要点全落 |
| SB-13 | `tests/acceptance/slice-sb.test.ts`：B.8 七场景整链验收（真实 buildServer + Fake） | 三段式 it ×7 |
| SB-14 | 全量回归 + README 运维段（环境变量、恢复语义、目录布局） | exit=0 双门 |

每任务：失败测试 → 最小实现 → exit=0 双验证 → 单提交；UI 任务前置三件套确认（C 节已含，逐任务开工前如有增量再补）；不触碰冻结文件与术语禁区（Unit/Lesson/Chapter/Module 零出现）。

## 附录：生成提示词规范 v2.1（2026-09-06，源自 ai-course-coach skill 对齐）

落地位置：`AiOutlineGenerator.SYSTEM_PROMPT` 与 `OneShotVersionGenerator.SYSTEM_PROMPT`。
测试以断言锁定关键性质；Fake 路径不受影响（离线确定性照旧）。

### 大纲生成提示词要点

- **版本粒度**：一个版本 = 一个可独立完成的学习单元（约数小时，覆盖 2-4 个章节主题）；
  完整课程通常 8-20 个版本；学习者按阶段组织时，阶段拆分为更细版本（阶段名作 title 前缀），
  estimatedStudyTime 以小时/天计。
- **忠实映射大纲草稿**：学习者贴出详细大纲时，阶段划分与章节要点（含原编号）保留进各版本
  scope；不得丢弃、合并或重排。
- **teachingNorms.interactionRules 必须包含的教学动作**（版本内容生成逐条执行）：
  以故事或实际问题开场 / 一次只呈现一个小代码块或概念块 / 新概念新工具首次出现立即解释 /
  每个概念后一个小实验 / 示例可运行并解释为什么这么写。
- **敏感主题边界**：命理/医疗/法律/财务等 → boundaries.safety 含
  "学习与象征性分析，不构成专业建议；避免绝对化与宿命论表达"。

### 版本内容生成提示词要点

- **Activity 粒度** = 一个小教学步骤（一个概念 + 一个示例 + 一个小实验）；title 保留学习者
  原章节编号。
- **contentBlocks 按 interactionRules 逐条执行**：故事/问题开场 → 小代码块或概念块 →
  新 API 首次出现就地解释 → 小实验收尾（验证步骤 + 预期结果 + 一个常见错误）→
  抽象概念附比喻。
- **题目设计**：required 至少一道"应用到新例子"；每版本至少一道 self-check 且 rubric
  覆盖闭卷回忆四关（一分钟复述 / 三要点清单 / 新例应用 / 一个常见错误）；
  rule 判定题 reviewable: true（复习轨复用，spec §8.4）。
- **summaryForNextVersion 分段模板**：【核心概念】【关键代码】【实验记录】【常见错误】
  【回忆检查点】（3 个闭卷问题）——喂下一版本衔接，同时作为未来 S-D 复习卡与间隔复习素材。

### 来源对照（ai-course-coach SKILL.md → 提示词）

| SKILL.md | 落点 |
|---|---|
| Teaching Rules 2-5（故事开场/小块呈现/API 即时解释/小实验） | 版本提示词·结构规则 |
| explain-again（降低抽象/比喻/逐行） | 版本提示词·比喻要求 |
| Recall gates（复述/三要点/应用/错误意识） | 题目设计规则 + self-check rubric |
| Summary HTML（common mistakes/recall card/experiment log） | summary 分段模板 |
| 真实课程版本粒度（10-20 版） | 大纲提示词·版本粒度 |

## 决策裁定记录（2026-09-05 复核后落档）

| # | 决策 | 裁定 | 理由与影响 |
|---|---|---|---|
| 1 | 学习记录存储（spec §8.3 SQLite 条款） | **SQLite 延后**：MVP 用文件 `learning/sessions\|progress`（原子写）+ 课程级锁串行化 + 会话创建幂等键，保证「同一（学习者, snapshot, mainline）至多一个未结束会话」不变式 | 单机单学习者 MVP；锁+幂等已足够支撑同一不变式。SQLite 唯一约束在多学习者/并发需求出现时（S-D 复习调度或多人）引入，届时迁移 sessions 目录 |
| 2 | 质量门范围（spec §9.8） | **MVP 收窄**：gateVersion="sb-mvp-1"，仅确定性检查（1/2/4/5/7 + 检查 3 的载荷级降级）；检查 3 语义级一致性、检查 6 领域规则本切片不实现 | 无人工审核前提下先保证结构与引用强校验；语义/AI 复核随 gateVersion 升级（升级必须换 gateVersion） |
| 3 | 学习端目录 | **提前到本切片**：`/learn/courses` 列出 AI 课程行（原 S-C 项），否则「开始 v1」无入口 | 学习端目录只读展示 kind:"new" 课程；不影响学习端旧课程 |
| 4 | D 的执行方式 | **逐任务直接 TDD**（SB-1..SB-3 已按此完成并通过复核） | 每任务失败测试 → 最小实现 → exit=0 双验证 → 单提交；UI 任务前置三件套已含于 C 节 |

以上四项经复核确认「已体现在实现方向中」，本表为正式落档；后续任务（SB-4..）按此执行，再变更需重开裁定。

### 补充裁定（同日）

| # | 事项 | 裁定 |
|---|---|---|
| 5 | snapshotId 生成实现分叉 | **统一为 `modules/generation/ids.ts` 的 `newSnapshotId()`**；version-store 的私有副本已删除（SB-4 前完成，非阻塞建议采纳） |
