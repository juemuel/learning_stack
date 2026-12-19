# Learning Studio — 当前运行时（2026-10-08 逐 Activity 学习接入）

## 固定 D 盘启动 Learning Studio

源码、构建和启动目录统一为 `D:\proj\ForLearn\learning_stack\apps\learning-studio`。从任意工作目录运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\proj\ForLearn\learning_stack\scripts\start-learning-studio.ps1
```

默认端口 4450，先构建 D 项目的网页资源，再启动现有 CFA 学习服务。保持原数据目录 `D:\proj\ForLearn\learning_stack\data`、运行目录 `.learning-studio\cfa-adaptive`、课程 `cfa--level-1` 和应用内 `.env`。AI 超时默认 240000 ms，可用 `-AiTimeoutMs` 指定。

只检查解析出的路径（不加载 `.env`、不构建、不启动服务）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\proj\ForLearn\learning_stack\scripts\start-learning-studio.ps1 -CheckOnly
```

已有 D 网页构建可使用 `-SkipBuild`；需要其他端口时加 `-Port 4451`。入口不会自动停止现有服务，也不会根据端口杀进程。迁移后 D 的 `scripts\start-cfa-learning.ts` 必须存在；缺文件时会明确失败，不能转回历史 C 副本。



本地学习与制作工作区。当前为**可验收的 MVP 基线**：AI-first 主链（S-A 大纲闭环 +
S-B Version 生成底座 + 学习播放核心）与 S-D 复习分轨（错题/闭卷回忆/间隔调度）已固化；
legacy 课程经只读导入展示，`data/` **只读归档，本产品永不写入**。

内容层级与术语口径（Course → Version → Activity → ContentBlock、旧系统 Step/卡片映射、
基数关系）见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

## MVP 基线与边界（2026-09-21 更新）

**只支持**以下主链（每一步都有验收测试覆盖）：

```text
用户描述/参考资料 → LearningDesignContract（两阶段 AI）→ 大纲审阅/激活
  → 激活冻结运行模式：默认整版快照 / 逐 Activity 规划与逐步生成
  → 主线学习（不可变来源、会话/断点、完成归档解锁下一版本）
  → 复习分轨（Version 完成 → 错题/复习项 → 闭卷回忆 → mastered/needs-review → 间隔调度）
```

**明确不包含**（不要在本基线上排期或验收）：

- AI 生成新复习题（复习只复用来源快照原题）；知识点级调度（知识点仅作标签）。
- 联网检索层——已驳回至 backlog 第三层，实施前必须重新走 spec 修订 + 设计包 + 审批。
- SQLite 持久化——当前为文件存储（jsonl + 原子目录 + manifest），裁定延后。
- 人工内容编辑器/课程地图编辑主线——旧 Slice 4 Task 19–23 **保持冻结**，
  向导与地图编辑器路由仅作内部诊断保留，不在主导航。
- 旧发布主线（人工挂载 legacy HTML → 课程级发布）——同上冻结。


## 本地运行

```powershell
cd apps/learning-studio
pnpm install
pnpm dev       # 开发模式：Vite(4311) + API(4310)，带热更新
```

生产模式：

```powershell
cd apps/learning-studio
pnpm build     # 构建 web 与 server 到 dist/
pnpm start     # 单进程同时提供 web 与 API
```

默认访问地址：**http://127.0.0.1:4310**

## 常用命令

```powershell
pnpm test       # Vitest 全部测试（真实 provider 验收默认跳过）
pnpm typecheck  # web + server 双 tsc 检查
pnpm build      # vite build + tsc 编译 server
```

真实 AI provider 主链验收（发布候选检查；产生真实外呼，需 `.env` 已配置）：

```powershell
$env:LEARNING_STUDIO_REAL_AI="1"; pnpm vitest run tests/manual/real-provider-mainchain.test.ts
```

覆盖五项收口验证点：Contract 失败 fail-closed 且零大纲调用；参考资料贯穿激活与
Version 生成；跨课程无 JLPT/CFA/Python 模板污染；生成失败不落快照、retry 可恢复；
生成→学习→断点恢复→完成解锁链路。

**验收记录（2026-09-15，dots.ai 真实 provider，4/4 通过）**：runtime 使用可断点续跑的
`.real-acceptance-runtime/`（gitignored；删除即从头全量重跑）。本轮验收发现并已修复两个
真实链路缺陷：① OneShot 提示词未枚举 ContentBlock 判别联合与 QuestionBinding 必填字段，
真实模型自造形状被质量门拒绝（SCHEMA_FAILED）——Fake 生成器恰好合规，Fake 测试无法暴露；
现已把确切 JSON 契约写入提示词并以 `oneshot-prompt-contract.test.ts` 锁定。② 慢 provider
（整版生成 >2 分钟）会撞默认超时，验收 harness 强制 600s；生产环境请按需设置
`LEARNING_STUDIO_AI_TIMEOUT_MS`。生成侧失败根因（质量门 issues / 网关消息）现落服务端日志。

## 只读导入行为

- 启动 / 点击「重新扫描」时会遍历 `data/` 下所有课程目录，读取 `course-state.json` 并规范化状态。
- 课程状态（`planned`/`current`/`teaching`/`version-completed`/`mastered` 等）会映射为
  `not-started` / `in-progress` / `reviewing` / `needs-review` / `mastered`。
- 无法解析的状态文件会给出 `INVALID_STATE_FILE` 警告；旧状态会给出 `UNKNOWN_STATUS` 警告；
  引用了但未生成对应 HTML 的版本会给出 `MISSING_LEGACY_FILE` 警告。
- 警告不会中断扫描，也不会写入 `data/`。

## 沙箱限制

Legacy HTML 只在满足以下 CSP 的 iframe 中打开：

```text
sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:
```

- iframe 使用 `sandbox=""`（无 `allow-scripts` / `allow-same-origin`），脚本与顶层导航被禁用。
- 服务端通过词法 + `realpath` 双重校验包含关系，并捕获读取错误返回 404，防止目录穿越与绝对路径泄露。
- 任何旧版页面都无法获得权限或写入本地状态——它只是被展示。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LEARNING_STUDIO_HOST` | `127.0.0.1` | 监听地址 |
| `LEARNING_STUDIO_PORT` | `4310` | 监听端口（1–65535） |
| `LEARNING_STUDIO_DATA_DIR` | `<仓库根>/data` | 数据根目录，必须位于仓库根内 |
| `LEARNING_STUDIO_RUNTIME_DIR` | `<仓库根>/.learning-studio` | 运行时/草稿目录（本 slice 仅占位） |

配置绝不读取 `HOME` 或 `CODEX_HOME`。

## 工作区

### 今日学习与误区档案（2026-10-25）

- 默认学习首页 `/learn` 聚合已激活 AI 课程的下一章、真实章节完成进度和到期复习；可切换继续学习或优先复习。原课程列表保留在 `/learn/courses`。
- 首页同时保留其他已有课程与旧版资料入口，同 ID 课程去重；课程目录与 AI 状态独立降级。
- `/learn/mistakes` 展示完成章节后归档的学习错题、历史原题、来源章节标识、连续通过次数与实际复习记录；可按课程和巩固状态筛选。不会生成错误原因诊断或新题。
- 学习区与制作区使用独立导航；手机宽度保留工作区内的横向导航。
- 两个新查询端点 `/api/learning/home` 与 `/api/review/courses/:courseId/mistakes` 只读，不触发 AI、生成或学习状态写入。现有服务需要加载新服务端代码后提供这些端点。
- 产品方向及第一轮范围见 [方向与设计](../../docs/superpowers/specs/2026-10-25-learning-experience-round-one-design.md)，验收见 [实施记录](../../docs/superpowers/progress/2026-10-25-learning-experience-round-one.md)。
- 已完成章节详情展示“本章学习证据”：按不可变来源与检查点汇总实际作答、最终答对、订正和待巩固记录，自评/回忆单列；历史未保存作答时明确说明。证据查询不读原始答案或私有 Evidence，不新增 AI 调用。见 [学习证据设计](../../docs/superpowers/specs/2026-10-25-learning-evidence-design.md)。

- **学习**（`/learn/courses`）：课程卡片、课程详情、AI 课程 Version 学习页（会话/断点/完成解锁）、legacy 沙箱查看器。
- **制作**（`/author/courses`）：课程库（AI 课程 + 只读导入报告）。
- **用 AI 创建大纲**（`/author/syllabus/new`）：普通用户唯一的新建课程入口（NL 描述 + 参考资料）。
- 内部诊断（无主导航入口，路由保留）：三步向导 `/author/courses/new`、课程地图编辑器 `/author/courses/:id/map`、修订页 `/author/revisions`——属冻结的旧制作主线，不投入。

## 学习页与 AI 判定（Activity Teaching Page，2026-09-22）

- **学习步骤轨道**：多 Activity 版本左侧导航（已完成 ✓ 可回看、当前高亮、未解锁置灰）；已完成活动默认折叠为标题行，「展开回看」可查看内容块（题目不回放）。
- **锚点题就地渲染**：`placement: { anchorBlockId }` 的题目渲染在锚定内容块之后（讲完当场检查），`activity-end` 题保持在末尾。
- **AI 语义判定（aiEnhanceFeedback）**：主线 short-answer 在 rule 精确匹配判错时外呼 AI 做语义判定（可把 incorrect 升级为 correct，反馈为教练式逐句点评，按快照生成时的 languageStyle 行文）；rule 判对/选择题/空答案零外呼。**AI 通道任何失败静默降级为 rule 结果**（`judgedBy: "rule"`），学习提交永不因 AI 失败报错——与生成链路的 503 `AI_UNAVAILABLE` 语义故意不同。整版模式学员答案原文与 AI 反馈不落盘；逐 Activity 模式采用下述独立 Evidence 例外。

## 自主课程设计（Autonomous Course Design，2026-09-21）

课程创建是 AI 主导的初始化流程（`docs/superpowers/specs/2026-09-21-autonomous-course-design-design.md`）：

- **最小输入**：一句自然语言课程意图（`seed`）。课程重点、学习顺序、题型与复习规则全部由
  AI 推导并标注来源与置信度；没有前置问卷。
- **Contract 审阅暂停点**：AI 先生成课程设计草稿（`LearningDesignContract`，含互动节奏
  `interactionPolicy` 与掌握/复习规则 `masteryPolicy`），用户在摘要页「接受课程设计」或用
  一句话修改（重新推导为新草稿修订）；确认后生成正式大纲。
- **未确认 Contract 不产生正式 Version 快照**：Version 生成要求当前大纲修订绑定**激活时绑定**的已批准 Contract revision（`contractRevisionId` 贯穿大纲激活包与快照 manifest）。
  生成读取激活时绑定的历史 Contract，之后批准新的 Contract 不改变已冻结课程的目标与预算。
- **旧 `userBrief` 兼容**：`POST /api/authoring/syllabus/generate` 保留为兼容 shim——生成
  provisional 大纲草稿（provider 可用时附带未批准的 Contract 草稿），不批准、不激活、不产
  生快照；新 UI 走显式 Contract 流程（`/api/authoring/contract/generate` → `approve` →
  `courses/:id/syllabus/generate`）。
- **真实 provider 失败语义**：Contract/大纲/版本生成在 provider 未配置时返回
  `503 AI_UNAVAILABLE`，AI 输出未通过确定性质量门时受控失败，绝不静默回落模板内容。

## AI 运行时（S-A/S-B）

### 环境变量（AI provider）

| 变量 | 说明 |
| --- | --- |
| `LEARNING_STUDIO_AI_BASE_URL` + `LEARNING_STUDIO_AI_MODEL` | 配置后启用真实 AI（OpenAI 兼容 `POST {base}/chat/completions`）；二者缺一 → 大纲/版本生成返回 `503 AI_UNAVAILABLE`，绝不静默回落模板 |
| `LEARNING_STUDIO_AI_API_KEY` | 可选；默认以 `Authorization: Bearer` 发送 |
| `LEARNING_STUDIO_AI_AUTH_HEADER=api-key` | Dots 等 provider 使用 `api-key: <key>` 时设置；省略则使用 Bearer |
| `LEARNING_STUDIO_AI_TIMEOUT_MS` | 可选；默认 30000 |
| `LEARNING_STUDIO_OUTLINE_GENERATOR=fake` / `LEARNING_STUDIO_VERSION_GENERATOR=fake` / `LEARNING_STUDIO_CONTRACT_GENERATOR=fake` | 显式开发离线模式（确定性 Fake）；测试经 `buildServer` 注入同等效果 |

### 大纲/版本生成的 AI 请求计量（Generic Learning Design Contract，2026-09-14）

- **初次大纲生成按两次 AI provider 请求计量**：先推导 LearningDesignContract（学习设计契约），
  再生成含该契约的完整大纲；两阶段共享同一 provider 与 RPM/并发预算。大纲微调同样先
  重新推导契约再整份再生。
- **Contract 阶段失败时不调用大纲阶段**：整体按受控失败处理（503/502 语义不变），绝不回落模板。
- **用户参考资料（可选，只来自请求输入）**：至多 4 条、每条内容 4,000 字符、进入 prompt 的
  资料总量 12,000 字符，以显式分隔标记包裹；参考资料参与幂等请求指纹。
- **语义审查（LearningDesignReviewer）当前未配置**：内容生成只经过确定性质量门
  （Schema/引用闭合 + 契约自洽 + 声明负载上限），服务以 `reviewMode` 显式暴露
  "deterministic-only"，不假装完成语义审查。

SSRF 守卫：AI endpoint 仅允许公网 http/https；固定已验证 IP 直连、拒绝重定向与数字字面量 host。

服务端启动时会读取 `apps/learning-studio/.env`（显式进程环境变量优先）。Dots OpenAI 兼容配置示例：

```env
LEARNING_STUDIO_AI_BASE_URL=https://note3-prev-api.askdiandian.com/v1
LEARNING_STUDIO_AI_MODEL=dots3-note-prev
LEARNING_STUDIO_AI_API_KEY=your-key
LEARNING_STUDIO_AI_AUTH_HEADER=api-key
```

### 版本生成时序（Eager Version Generation，2026-09-24）

适用于 `version-snapshot` 运行模式的课程；`adaptive-activity` 课程走逐 Activity 生成，不在本节规则内。

- **激活大纲 = 最终确认**：`activate` 成功后大纲立即冻结，`fineTune` / 再次激活 /
  `generateOutlineFromContract` 统一返回 `409 SYLLABUS_LOCKED`。激活后发现大纲不合适的出路是新建课程。
- **激活后预生成第一个 Version**：激活事务提交并释放课程锁后，服务端调度 v1 的持久化 Generation Job
  （不等待 AI 完成，激活接口立即返回）。
- **完成后预生成相邻下一个 Version**：`completeVersion` 完成 progress/session/review 落盘并释放课程锁后，
  调度紧邻的下一个 Version；最后一个版本不调度，不提前生成全部 Version。
- **学习页不触发生成、不轮询**：只读取已生成快照，或一次性展示既有 Job 状态（生成中 / 失败 / 未开始）
  并引导返回课程总览。
- **Job 异步失败不回滚主线**：激活与版本完成不因生成失败而撤销。失败保留可见的 Job 状态，课程总览
  提供原 Job 的重试入口（不重建业务身份）；对 `not-started` 且无 Job 的版本提供手动「开始生成」
  （幂等，再点不建第二个 Job）。
- **存量课程补偿**：启动时在 generation 恢复之后扫描每门已激活大纲，首版本既无快照也无 Job 的补调度
  一次；已有 Job（含失败）只保留状态、不自动重试；已有快照不覆盖。
- **双路径纪律**：`POST /api/courses/:courseId/versions/:blueprintId/generation` 保持 fail-fast
  （未配置 provider → `503 AI_UNAVAILABLE`，不建 Job）；服务端预生成走 persist-then-fail（Job 先落盘，
  再以可见的 `failed(AI_UNAVAILABLE)` 收场）。
- **成本提示（明示）**：激活即预生成意味着**每门课激活即消耗一次真实生成**，即使用户从不学习；
  每完成一个版本再消耗下一次。这是产品取舍。

### 运行时布局

```text
.learning-studio/
├── authoring/events.jsonl        # 幂等事件（大纲激活 + 版本生成 attempt），末行截断自动隔离 *.corrupt
├── authoring/jobs.jsonl          # 生成 Job（append-only，状态机 queued→running→succeeded/failed/recovery-required）
├── syllabus/<courseId>/          # course.json / draft.json / current.json / rev-N（原子包）
├── versions/<courseId>/<syl>/<bp>/snap-<id>/.   # 不可变 Version 快照（manifest/content/questions）
├── adaptive/<course>/<syl>/<bp>/<run>/ # run/session/plan、activities、jobs/inputs/evidence、intents、archives
├── adaptive-diagnostics/<job>/<attempt>.txt # 服务端诊断，1 MiB 上限，不能作为 web root
├── learning/sessions|progress/   # LearningSession 与主线进度
├── review/<courseId>/            # items/（ReviewItem 每项一文件）+ sessions/（ReviewSession）
├── review/rebuild/<courseId>/    # 补齐标记（意图先行：写项前落盘，全部项持久化成功才删除）
└── quarantine/                   # 损坏/身份不符的包隔离区（保留证据，交运维裁决）
```

### 启动恢复

每次启动依次执行 authoring → syllabus → legacy generation → adaptive intent/publication/bootstrap → **mixed review**：临时目录清理、
事件对账（激活闭环补 completed；生成 Job queued 续跑、running 按快照/manifest/事件对账为
succeeded / failed(retryable) / recovery-required+隔离）；review 恢复对每个 rebuild 标记定位
已结束 LearningSession 幂等补齐缺失项后删标记——无会话/快照不可读 → 标记保留告警
（fail-closed）。adaptive 先重放所有作答事实，再所有完成事实，然后对账发布引用和任务、
补齐最早未完成版 pending/bootstrap，最后恢复两种来源的复习标记。锁内 primitive 不递归加锁，
调度与 provider 在锁外；失败任务仅显式重试。legacy generation 恢复之后紧接一次 version-snapshot
存量补偿扫描（首版本无快照且无 Job 的课程补调度，已有 Job 含失败只保留状态，见「版本生成时序」）；
扫描中单门课程读取或调度失败只记日志，不阻塞启动。

## 说明

- **就地追问助教（2026-10-25）**：AI 课程当前活动和展开回看的活动中可点“问助教”，引用正文、自由提问或换例子。每个新问题先给提示，再主动推进至思路引导和完整讲解。问答独立保存在 runtime 的 `tutor/threads`，刷新可恢复；GET/展开/轮询只读，只有显式提问或重试调用现有配置的 AI 网关。问答不改变作答、进度、复习或学习证据；旧 HTML 继续只读展示。未配置 AI 时仍可回看问答。服务重启前可用 `/api/learning/tutor/status` 核对 activeRequests=0。

- AI 课程保存学习进度（LearningSession 断点 + 主线完成状态）；legacy 课程不保存进度，只读展示。
- **复习分轨（S-D，2026-09-21）**：Version 完成时按学习表现单向派生复习项（错题 + reviewable 题，
  标记先行 + 启动恢复补齐）；复习 API 走服务端判题（复用学习侧 judgeAnswer），间隔阶梯 1/3/7/14 天
  封顶、连续 3 次判对 mastered（`scheduler.ts` 常量）；复习 attempt 只写 ReviewSession 不写主线；
  复习与主线完全解耦（互不阻塞）。
- UI 为占位视觉方向，正式视觉由独立的设计审批流程决定。

## 逐 Activity 模式 API 与验收

激活请求可带 runtimeMode: "adaptive-activity"；缺省为 "version-snapshot"。模式冻结后不迁移旧记录。
POST /api/learning/sessions 绑定稳定 pending session/run，即使首步仍在生成也能 GET 等待状态。
GET /api/learning/sessions/:id 包含 runtimeMode、全部 slots、已发布 activities/questions、
activitySources、generation 和安全 completion.status（not-started/pending/completed）；学习读取不调度。版本状态的 ready/readyCount/plannedCount
独立于 hasSnapshot（逐 Activity 恒为 false）。

该模式的 attempts 请求体为 {answer,activitySnapshotId}，complete-activity 为
{activitySnapshotId}，二者必须带 Idempotency-Key；complete-version 也必须带 key。
POST /api/learning/sessions/:id/continue（key 必带，无 body）用于显式补偿/失败重试。
全部活动已完成但 completion 为 pending 时显示「继续完成收尾」，endedAt 已写也保留入口。
200 完成响应若复习或下版效果未补齐，页面继续显示收尾状态；非空计划全完成/归档后停止轮询。
空 slots 的 queued/running 规划初屏仍只 GET 轮询到首步出现。
completion 字段对历史客户端可选，旧整版 DTO 不变；GET 不重放 intent。
全计划完成后冻结 completion archive，复习使用 source 联合和 itemId 对应的 questionItems；
旧 sourceSnapshotId 与 questions 仍兼容读取。原始 Evidence/答案/判定载荷/诊断不会出现在学习 DTO。

服务器在独立 evidence/ 中保存本运行受限答案、实际反馈和全部错答/重试，跟随运行保留。
生成输入逐条绑定并冻结 immutable 原题 prompt/type/choices ID→text，结合所有错答与正确
重试解释答案；同 job 重试不改变原题语义、输入哈希或实际请求。缺失/串来源拒绝生成。
规划与发布先保证 content-block-count 能容纳全部必需槽位，为每个后续槽位预留一块；
remainingLoadBudget 为本步可消费预算。同 metric 重复规则取最严有限上限，null 不覆盖它，
完成终检使用相同归一规则。沿用现有可计数指标，不新增 minimum 或领域计数系统。
纯阅读不产生掌握证据；结构质量门与真实教学质量验收分开。
公式提供可访问 LaTeX 文本 fallback，无数学排版依赖。

[可复现验收说明](../../docs/superpowers/progress/2026-10-08-adaptive-activity-learning-acceptance.md)
包含实际应用的临时 HTTP 入口、模式选择与完整路线。本轮真实 AI 外呼为 0；explicit fake
协议夹具不能当作真实 AI 教学质量或 V2 教学深度证明。

当前定向修复验证（2026-10-08）：96 passed / 1 skipped测试文件，740 passed / 5 skipped用例；typecheck、离线build、diffcheck通过，真实AI0。最新本地临时验收服务为4418；02845的736为历史结果，详见上述验收说明。
