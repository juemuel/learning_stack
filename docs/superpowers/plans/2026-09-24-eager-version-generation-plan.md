# Eager Version Generation and Final Syllabus Lock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Version 生成从“进入学习页后懒触发”调整为“最终激活大纲后预生成 v1、完成当前 Version 后预生成下一 Version”，并把大纲激活定义为最终确认点。

**Architecture:** 保留现有持久化 Generation Job、异步执行、重试和启动恢复机制，但新增一个由服务端调用的 `VersionPrefetchScheduler` seam。Syllabus 激活成功并释放课程锁后调度第一个 Version；`completeVersion` 完成主线进度与会话落盘并释放课程锁后调度下一个 Version。学习页只读取已生成快照或展示已有 Job 状态，不再在页面挂载时创建 Generation Job，也不再负责持续轮询。

**Tech Stack:** TypeScript 7, Node.js 24, Fastify, React 19, Vitest 4, 现有 `CourseLock`、`GenerationService`、`GenerationJobStore`、JSON 原子落盘与启动恢复机制。

**Spec:** `docs/superpowers/specs/2026-09-03-learning-studio-ai-first-version-runtime-design.md`（本计划调整其中“学习页触发生成”的现行实现口径）；相关现状见 `docs/superpowers/ROADMAP.md`、`apps/learning-studio/README.md` 和 `docs/superpowers/specs/2026-09-22-activity-teaching-page-design.md`。

## Global Constraints

- Contract 草稿阶段仍允许自然语言修改；大纲最终 `activate` 成功后，大纲立即冻结，不再允许 `fineTune`、重新激活或经 `generateOutlineFromContract` 再生成大纲草稿（三个入口统一 `SYLLABUS_LOCKED`，不留侧门）。
- 本计划 **supersede** S-A spec 的「无快照阶段允许 fork 微调并重新激活」条款（2026-09-02 设计 §5.6）：冻结语义与预生成一致（激活后 v1 Job 立即创建，fork 会使在途 Job 以 `SYLLABUS_CHANGED` 报废）。激活后发现大纲不合适的产品出路 = 新建课程（现状「快照存在后本就不可改」，冻结只是关闭无快照窗口期，不削减长期能力）——spec 须明示这一句。
- 大纲激活接口不等待 AI Version 内容生成完成；只负责持久化激活结果并创建可追踪的 Generation Job。
- 激活一次只预生成当前大纲的第一个 Version；完成一个 Version 后只预生成其紧邻的下一个 Version，不提前生成全部 Version。
- 同一 `(courseId, syllabusRevisionId, blueprintId)` 业务身份最多一个快照和一个可复用 Job；重复调度必须返回现有快照或现有 Job，不创建重复执行。
- 预生成必须在激活/完成操作释放 `CourseLock` 后调用；不得在 `completeVersion` 的锁内重新进入 `GenerationService`，避免 `CourseLock` 非重入造成死锁。
- Version 生成失败不回滚已经成功的大纲激活或 Version 完成；失败必须保留可见的 Job 状态和可重试入口。
- `VersionLearningPage` 不再拥有“无快照 → POST generation → poll Job”的职责；学习页只消费快照，必要时读取一次状态并提示用户返回课程总览刷新。
- 既有 Review 分轨钩子继续在 Version 完成事务内执行；预生成调度属于主线提交后的独立动作，不能阻塞或回滚复习项创建。
- 现有旧运行时数据不能因为取消懒生成而卡死；已激活但无快照、无在途 Job 的课程必须有一次性补偿调度或明确的迁移/恢复路径。
- `data/` 只读；所有新状态继续写入 `.learning-studio/`，并沿用现有事件、Job、manifest 和原子目录语义。

## Review Focus

1. **激活幂等与重复调度：** 同一激活请求重放、页面重复提交、服务重启都只能复用同一 v1 快照或 Job；测试覆盖激活结果已持久化但 HTTP 响应丢失的重放。
2. **激活即冻结：** 激活后任何 `fineTune`、`generateOutlineFromContract`、旧 token 激活和草稿写入都返回 `SYLLABUS_LOCKED`，而激活前的 Contract/大纲修改仍可用。破坏面：slice-sa「无快照阶段 fork 重激活（rev-1 → 微调 → rev-2）」与 slice-sb 场景 4（在途换修订）按新语义重写——场景 4 的 `SYLLABUS_CHANGED` 锁内重核从主路径降级为纯防御网（保留实现与测试，但不再是用户可达流程）。
3. **完成后的锁语义：** `completeVersion` 写入 progress/session 后才调度下一 Version；调度不能在课程锁内执行，也不能让调度失败反向撤销 Version 完成。
4. **失败与重试：** provider 不可用、Schema/质量门失败和 Job 已在途时，激活/完成接口仍返回主线成功；课程状态能显示失败 Job，并使用原 Job retry，不重新创建业务身份。**双路径纪律**：HTTP `POST /generation` 保持「未配置 provider → 503 且不建 Job」的 fail-fast；仅预生成内部走 persist-then-fail（Job 先落盘、attempt 以 `AI_UNAVAILABLE` 失败收场）——两条路径不得共用同一入口。
4a. **`locked` 语义涟漪：** `locked` 从「存在快照」改为「存在已激活 current」时，同步统一 `listAiCourses` 行、课程库卡片、`activate`/`fineTune`/`generateOutlineFromContract` 的 `SYLLABUS_LOCKED` 触发点（都查 current 而非快照）；同 key 激活重放的 early-return 路径必须同样经过锁外幂等调度（或返回既有 Job），不得绕过。
5. **存量课程与学习页：** 已有无快照课程、已生成课程、生成中课程、失败课程分别进入正确页面状态；学习页挂载不会再发送 generation POST，也不会启动定时轮询。

## 文件地图

### 新增

- `docs/superpowers/specs/2026-09-24-eager-version-generation-design.md`：记录本次产品时序、激活即冻结、预生成范围和失败语义。
- `apps/learning-studio/src/modules/generation/version-prefetch.ts`：预生成调度接口、稳定幂等 key 和激活/完成两个触发原因。
- `apps/learning-studio/tests/generation/version-prefetch.test.ts`：调度去重、现有 Job/快照复用、失败可见性测试。
- `apps/learning-studio/tests/acceptance/eager-version-generation.test.ts`：激活 → v1 Job、v1 完成 → v2 Job 的服务端链路验收。

### 修改

- `apps/learning-studio/src/modules/generation/generation-service.ts`：抽出可供服务端预生成使用的持久化调度入口；允许缺少 provider 时先持久化 Job，再由执行 attempt 进入 `AI_UNAVAILABLE` 失败态。
- `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`：激活后立即冻结；在锁外调用预生成调度；移除激活后无快照仍可微调的分支。
- `apps/learning-studio/src/modules/learning/learning-service.ts`：增加锁外 `afterVersionCompleted` 调度 seam，完成 v1 后触发下一 Version。
- `apps/learning-studio/src/server/app.ts`：装配同一个 `VersionPrefetchScheduler` 到 SyllabusService 和 LearningService，并接入启动补偿扫描。
- `apps/learning-studio/src/shared/syllabus-contracts.ts`：更新 `locked`/激活结果 DTO，增加首个 Version 预生成状态的可选返回字段。
- `apps/learning-studio/src/modules/learning/learning-service.ts`：扩展版本状态查询的返回结构，区分 `not-started`、`queued`、`running`、`succeeded`、`failed`、`recovery-required`。
- `apps/learning-studio/src/modules/learning/learning-routes.ts`：返回包含生成状态的版本列表，保持学习会话接口不变。
- `apps/learning-studio/src/web/api/learning-client.ts`：更新现有 `VersionStatus`、`VersionStatusesResult` 和预生成结果类型。
- `apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx`：激活后显示 v1 生成状态；删除激活后微调入口；提供 Job 失败的重试入口或跳转到课程状态。
- `apps/learning-studio/src/web/pages/CourseDetailPage.tsx`：显示每个 Version 的未生成、生成中、已就绪、失败状态；不以进入学习页作为触发条件；对 `not-started` 且无 Job 的 Version 提供手动「开始生成」入口（走 scheduler 幂等调度，属用户显式操作而非自动触发——审批条件 4：运行期 scheduler 在建 Job 前崩溃的课程，用户不需重启即可自救）。
- `apps/learning-studio/src/web/pages/VersionLearningPage.tsx`：删除首次生成和 `pollJob`；快照不存在时只读取一次版本状态并展示“后台生成中/失败，请返回课程总览处理”。
- `apps/learning-studio/tests/syllabus/syllabus-service.test.ts`：激活即锁定、激活后禁止微调、激活后调度 v1。
- `apps/learning-studio/tests/learning/learning-service.test.ts`：完成后锁外调度下一 Version、调度失败不回滚主线完成。
- `apps/learning-studio/tests/web/version-learning-page.test.tsx`：删除懒生成测试，增加学习页不触发 generation 的回归测试。
- `apps/learning-studio/tests/web/syllabus-course-page.test.tsx`、`course-detail-page.test.tsx`：状态展示、激活锁定和失败重试测试。
- `apps/learning-studio/tests/acceptance/slice-sb.test.ts`、`slice-sd.test.ts`：更新旧的“进入页面后生成”假设，固定新的预生成时序；slice-sb 场景 4 按冻结语义重写（fork 不可达，锁内重核为防御网）。
- `apps/learning-studio/tests/acceptance/slice-sa.test.ts`：「无快照阶段 fork 重激活（rev-1 → 微调 → rev-2）」用例按冻结语义重写为 `SYLLABUS_LOCKED` 拒绝路径（审批条件 1：破坏源是冻结而非页面假设，不可遗漏）。
- `apps/learning-studio/README.md`：更新 MVP 运行时说明、生成触发点、激活锁定规则和失败处理。
- `docs/superpowers/ROADMAP.md`、`docs/superpowers/progress/2026-09-24-eager-version-generation-progress.md`：登记调整批次和验收进度。

## Interfaces

预生成调度器采用以下边界，避免 SyllabusService / LearningService 直接依赖 GenerationService 的内部实现：

```ts
export type PrefetchReason = "syllabus-activated" | "version-completed";

export type PrefetchResult = {
  courseId: string;
  syllabusRevisionId: string;
  blueprintId: string;
  reason: PrefetchReason;
  outcome: "scheduled" | "existing-job" | "existing-snapshot" | "failed";
  jobId?: string;
  snapshotId?: string;
  status?: "queued" | "running" | "succeeded" | "failed" | "recovery-required";
  errorCode?: string;
};

export interface VersionPrefetchScheduler {
  schedule(input: {
    courseId: string;
    syllabusRevisionId: string;
    blueprintId: string;
    reason: PrefetchReason;
  }): Promise<PrefetchResult>;
}
```

`LearningService` 新增的回调只在课程锁释放后调用：

```ts
afterVersionCompleted?: (input: {
  courseId: string;
  syllabusRevisionId: string;
  completedBlueprintId: string;
  nextBlueprintId: string | null;
  endedAt: string;
}) => Promise<void>;
```

稳定幂等 key 格式固定为：

```text
version-prefetch:<syllabusRevisionId>:<blueprintId>
```

`reason` 只用于日志和验收，不参与业务身份；同一 Version 不因触发来源不同而产生第二个 Job。

## Task 0: 固化新时序与锁定语义

**Files:**

- Create: `docs/superpowers/specs/2026-09-24-eager-version-generation-design.md`
- Modify: `docs/superpowers/ROADMAP.md`
- Create: `docs/superpowers/progress/2026-09-24-eager-version-generation-progress.md`
- Test: `apps/learning-studio/tests/shared/eager-version-generation-docs.test.ts`

**Interfaces:**

- 记录 `activate` 是最终确认点；Contract draft/outline draft 在激活前可修改，激活后不可修改（`fineTune`、重新激活、`generateOutlineFromContract` 三入口统一拒绝）。
- 必答两项：① 明确 supersede S-A「无快照阶段 fork」条款并说明理由（在途 Job 报废）；② 明示「激活后大纲不合适 → 新建课程」的产品出路（现状快照存在后本就不可改，冻结不削减长期能力）。
- 记录激活后只预生成首个 Version，Version 完成后只预生成相邻下一个 Version。
- 记录 Generation Job 仍异步执行，但学习页不再触发或持续轮询。

- [ ] **Step 1: 写文档契约失败测试。**

```ts
it("locks the syllabus at activation and describes eager generation", () => {
  const spec = readFileSync("docs/superpowers/specs/2026-09-24-eager-version-generation-design.md", "utf8");
  expect(spec).toContain("激活大纲 = 最终确认");
  expect(spec).toContain("激活后预生成第一个 Version");
  expect(spec).toContain("学习页不触发 Generation Job");
});
```

- [ ] **Step 2: 运行文档测试确认失败。**

Run: `pnpm test -- tests/shared/eager-version-generation-docs.test.ts`

Expected: FAIL because the dated adjustment spec and progress record do not exist.

- [ ] **Step 3: 创建调整 spec、progress scaffold，并更新 ROADMAP。**

在 spec 中把旧的懒生成描述标成 superseded，明确两个触发点、失败语义和锁外调度纪律；progress 初始状态写为 `planned`，不伪造实现完成状态。ROADMAP 把当前 Activity 收口后的本调整登记为下一执行批次。

- [ ] **Step 4: 运行文档测试。**

Run: `pnpm test -- tests/shared/eager-version-generation-docs.test.ts`

Expected: PASS。

- [ ] **Step 5: Commit。**

```powershell
git add docs/superpowers/specs/2026-09-24-eager-version-generation-design.md docs/superpowers/ROADMAP.md docs/superpowers/progress/2026-09-24-eager-version-generation-progress.md apps/learning-studio/tests/shared/eager-version-generation-docs.test.ts
git commit -m "docs: define eager version generation flow"
```

## Task 1: 构建可复用的服务端预生成调度器

**Files:**

- Create: `apps/learning-studio/src/modules/generation/version-prefetch.ts`
- Create: `apps/learning-studio/tests/generation/version-prefetch.test.ts`
- Modify: `apps/learning-studio/src/modules/generation/generation-service.ts`
- Modify: `apps/learning-studio/src/modules/generation/job-store.ts`

**Interfaces:**

- Consumes: `GenerationService.trigger` 的快照/Job 去重规则、`GenerationJobStore.findByBusinessIdentity`、`VersionStore.hasSnapshotAt`。
- Produces: `VersionPrefetchScheduler.schedule(input): Promise<PrefetchResult>`，以及可供版本状态查询使用的 `generationStatusForVersion(courseId, syllabusRevisionId, blueprintId)`。

- [ ] **Step 1: 写调度器失败测试。**

覆盖以下单元行为：

```ts
it("creates one durable job for activation prefetch", async () => {
  const result = await scheduler.schedule({
    courseId: "course-a",
    syllabusRevisionId: "syl-1",
    blueprintId: "v1",
    reason: "syllabus-activated"
  });
  expect(result.outcome).toBe("scheduled");
  expect(result.status).toBe("queued");
});

it("reuses an existing job and never creates a second business identity", async () => {
  const first = await scheduler.schedule(input);
  const second = await scheduler.schedule({ ...input, reason: "version-completed" });
  expect(second.outcome).toBe("existing-job");
  expect(second.jobId).toBe(first.jobId);
  expect(jobs.created).toHaveLength(1);
});

it("returns existing snapshot without starting a job", async () => {
  versions.hasSnapshot = true;
  const result = await scheduler.schedule(input);
  expect(result.outcome).toBe("existing-snapshot");
  expect(jobs.created).toHaveLength(0);
});

it("persists a Job even when the provider is unavailable", async () => {
  generationProvider = null;
  const result = await scheduler.schedule(input);
  expect(result.outcome).toBe("scheduled");
  expect(result.status).toBe("queued");
  await runQueuedAttempt();
  expect((await jobs.get(result.jobId!))?.status).toBe("failed");
});
```

- [ ] **Step 2: 运行失败测试。**

Run: `pnpm test -- tests/generation/version-prefetch.test.ts`

Expected: FAIL because no scheduler interface exists and the current `trigger` rejects before persisting a Job when the provider is unavailable.

- [ ] **Step 3: 实现稳定幂等调度。**

在 `version-prefetch.ts` 中生成 `version-prefetch:<syllabusRevisionId>:<blueprintId>` key；先检查快照，再检查业务身份 Job，最后创建 queued Job。将 `GenerationService` 的“创建 Job”和“执行 attempt 前检查 provider”拆开，使后台调度能让 provider 缺失以可见 `failed(AI_UNAVAILABLE)` 结束，而不是让调用方丢失触发意图。**双路径纪律（审批条件）**：拆分不得改变 HTTP `POST /generation` 的 fail-fast 语义（未配置 → 503、不建 Job）——预生成的 persist-then-fail 走独立内部入口，`trigger` 的对外行为逐字节不变（既有路由测试为证）。

- [ ] **Step 4: 实现版本生成状态查询。**

优先返回 `succeeded`（已有快照）；否则读取同业务身份 Job；无 Job 返回 `not-started`。失败状态保留 `jobId` 和最后一次 `errorCode`，retry 仍调用原 Job 的 retry 流程。

- [ ] **Step 5: 运行生成相关回归。**

Run: `pnpm test -- tests/generation tests/acceptance/slice-sb.test.ts`

Expected: PASS；原有 HTTP generation 端点的幂等、retry、恢复和 `SYLLABUS_CHANGED` 语义不变。

- [ ] **Step 6: Commit。**

```powershell
git add apps/learning-studio/src/modules/generation/version-prefetch.ts apps/learning-studio/src/modules/generation/generation-service.ts apps/learning-studio/src/modules/generation/job-store.ts apps/learning-studio/tests/generation/version-prefetch.test.ts apps/learning-studio/tests/acceptance/slice-sb.test.ts
git commit -m "feat: add durable version prefetch scheduler"
```

## Task 2: 激活大纲即冻结并预生成 v1

**Files:**

- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-routes.ts`
- Modify: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-service.test.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-routes.test.ts`

**Interfaces:**

- Consumes: `VersionPrefetchScheduler.schedule`、`ActivateSyllabusResult.overview.current` 中的 `syllabusRevisionId` 与第一个 blueprint。
- Produces: 激活成功后返回可选 `firstVersionPrefetch`；`SyllabusService.fineTune` 在存在已激活大纲时返回 `SYLLABUS_LOCKED`。

- [ ] **Step 1: 写激活冻结与预生成失败测试。**

```ts
it("activation freezes the syllabus even before v1 snapshot exists", async () => {
  const activated = await service.activate(courseId, activationInput, "activate-1");
  expect(activated.overview.locked).toBe(true);
  expect(activated.overview.hasSnapshots).toBe(false);
  await expect(service.fineTune(courseId, { feedback: "改一下", expectedDraftRevision: 0 }, "tune-1"))
    .rejects.toMatchObject({ code: "SYLLABUS_LOCKED" });
});

it("schedules v1 after activation commits and does not hold the course lock", async () => {
  await service.activate(courseId, activationInput, "activate-1");
  expect(prefetch.calls).toEqual([expect.objectContaining({ blueprintId: "v1", reason: "syllabus-activated" })]);
  expect(prefetch.lockHeldDuringCall).toBe(false);
});

it("does not roll back activation when prefetch fails", async () => {
  prefetch.schedule = vi.fn().mockRejectedValue(new Error("scheduler unavailable"));
  await expect(service.activate(courseId, activationInput, "activate-1")).resolves.toBeDefined();
  expect((await service.getOverview(courseId)).current).not.toBeNull();
});
```

- [ ] **Step 2: 运行测试确认失败。**

Run: `pnpm test -- tests/syllabus/syllabus-service.test.ts tests/syllabus/syllabus-routes.test.ts`

Expected: FAIL because `locked` currently means “has a snapshot”, `fineTune` is allowed after activation without snapshots, and activation has no prefetch callback.

- [ ] **Step 3: 调整激活后的锁定判定。**

将 `SyllabusCourseOverviewDTO.locked` 定义为“存在已激活 current”而非“存在 Version snapshot”；激活成功后删除 draft 并固定 current。三个修改入口统一冻结：`fineTune`、`generateOutlineFromContract`、再次 `activate` 在检测到 current 后返回既有 `SYLLABUS_LOCKED`（审批条件 2/3）。`locked` 涟漪同步收口：`listAiCourses` 行与课程库卡片的锁定展示改查 current；同 key 激活重放的 early-return 路径（completed 事件幂等返回）同样经过锁外幂等调度或携带既有 Job 结果返回。

- [ ] **Step 4: 在锁外触发 v1 调度。**

让 `activate` 先完成现有课程锁内的事件、rev 包、current 指针和 draft 清理，再在 `withLock` 返回之后调用 scheduler。预生成异常只写日志并在 DTO/状态接口中保留可恢复状态，不撤销已完成的激活。

- [ ] **Step 5: 更新激活返回 DTO 和路由装配。**

将首个 blueprint 的预生成结果作为可选字段返回，方便 UI 立即显示“v1 正在准备”；重复激活请求通过稳定 Job identity 返回已有 Job/快照。

- [ ] **Step 6: 运行 Syllabus 回归。**

Run: `pnpm test -- tests/syllabus tests/acceptance/slice-sa.test.ts`

Expected: PASS；激活前 Contract/大纲草稿仍可修改，激活后三个修改入口（fineTune / generateOutlineFromContract / 再激活）全部被拒绝；slice-sa 的 fork 重激活用例改写为 `SYLLABUS_LOCKED` 拒绝后通过（审批条件 1）。

- [ ] **Step 7: Commit。**

```powershell
git add apps/learning-studio/src/modules/syllabus apps/learning-studio/src/shared/syllabus-contracts.ts apps/learning-studio/src/server/app.ts apps/learning-studio/tests/syllabus apps/learning-studio/tests/acceptance/slice-sa.test.ts
git commit -m "feat: freeze activated syllabi and prefetch v1"
```

## Task 3: 完成 Version 后锁外预生成下一 Version

**Files:**

- Modify: `apps/learning-studio/src/modules/learning/learning-service.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Test: `apps/learning-studio/tests/learning/learning-service.test.ts`
- Test: `apps/learning-studio/tests/acceptance/eager-version-generation.test.ts`

**Interfaces:**

- Consumes: `CompleteVersionResult.nextBlueprintId`、session 的 `syllabusRevisionId`、`VersionPrefetchScheduler.schedule`。
- Produces: `afterVersionCompleted` 回调；Version 完成响应增加可选 `nextVersionPrefetch`，不改变已完成主线的成功语义。

- [ ] **Step 1: 写失败测试。**

```ts
it("completes v1 and schedules v2 only after the course lock is released", async () => {
  const result = await service.completeVersion(sessionId);
  expect(result.nextBlueprintId).toBe("v2");
  expect(prefetch.calls).toEqual([expect.objectContaining({ blueprintId: "v2", reason: "version-completed" })]);
  expect(prefetch.lockHeldDuringCall).toBe(false);
  expect(await learning.readProgress(courseId)).toMatchObject({ completedBlueprintIds: ["v1"] });
});

it("does not schedule when v1 is the last version", async () => {
  const result = await service.completeVersion(lastVersionSessionId);
  expect(result.nextBlueprintId).toBeNull();
  expect(prefetch.calls).toHaveLength(0);
});

it("keeps v1 completed when v2 scheduling fails", async () => {
  prefetch.schedule = vi.fn().mockRejectedValue(new Error("temporary scheduler error"));
  await expect(service.completeVersion(sessionId)).resolves.toMatchObject({ completed: true, nextBlueprintId: "v2" });
  expect(await learning.readProgress(courseId)).toMatchObject({ completedBlueprintIds: ["v1"] });
});
```

- [ ] **Step 2: 运行测试确认失败。**

Run: `pnpm test -- tests/learning/learning-service.test.ts tests/acceptance/eager-version-generation.test.ts`

Expected: FAIL because the current completion path only runs the Review hook under the lock and never calls a next-Version scheduler.

- [ ] **Step 3: 把调度 seam 放在锁外。**

保留现有 `onVersionCompleted` Review hook 在锁内；将新 `afterVersionCompleted` 调用放在 `const result = await lock.withLock(...)` 之后。传入固定的 `courseId`、`syllabusRevisionId`、已完成 blueprint、`nextBlueprintId` 和完成时间。

- [ ] **Step 4: 只对相邻下一版本调度。**

当 `nextBlueprintId === null` 时不创建 Job；否则使用稳定 key 调度。scheduler 返回失败时记录 `[learning] next version prefetch failed`，但仍返回主线完成结果。

- [ ] **Step 5: 接入 app 装配。**

把同一个 scheduler 实例注入 `LearningService`；确保测试 Fake generator、真实 provider 和未配置 provider 都经过同一调度边界。

- [ ] **Step 6: 运行学习与复习回归。**

Run: `pnpm test -- tests/learning tests/review tests/acceptance/slice-sd.test.ts tests/acceptance/eager-version-generation.test.ts`

Expected: PASS；Review item 创建、主线 progress、Version 解锁和 v2 Job 调度均成立。

- [ ] **Step 7: Commit。**

```powershell
git add apps/learning-studio/src/modules/learning apps/learning-studio/src/server/app.ts apps/learning-studio/tests/learning apps/learning-studio/tests/acceptance/eager-version-generation.test.ts
git commit -m "feat: prefetch next version after completion"
```

## Task 4: 移除学习页懒生成和持续轮询

**Files:**

- Modify: `apps/learning-studio/src/web/pages/VersionLearningPage.tsx`
- Modify: `apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx`
- Modify: `apps/learning-studio/src/web/pages/CourseDetailPage.tsx`
- Modify: `apps/learning-studio/src/web/api/learning-client.ts`
- Modify: `apps/learning-studio/tests/web/version-learning-page.test.tsx`
- Modify: `apps/learning-studio/tests/web/syllabus-course-page.test.tsx`
- Modify: `apps/learning-studio/tests/web/course-detail-page.test.tsx`

**Interfaces:**

- Consumes: `VersionStatus.generationStatus`, `generationJobId`, `generationErrorCode`，以及激活/完成返回的可选 prefetch 状态。
- Produces: 页面挂载只执行一次状态读取；无快照且 Job 为 `queued/running` 时显示静态“后台生成中”；失败时提供课程级 retry；不再 POST generation，不再启动 `setTimeout` 链式轮询。

- [ ] **Step 1: 改写现有页面测试为失败测试。**

删除“快照未生成 → 自动触发生成并等待”和“学习页重试生成”作为产品行为的断言，替换为：

```ts
it("does not trigger generation or polling when the page mounts", async () => {
  backend = makeBackend({ withSnapshot: false, generationStatus: "running", generationJobId: "job-v1" });
  renderPage();
  expect(await screen.findByText(/后台生成中/)).toBeInTheDocument();
  expect(backend.stats.generationCalls).toBe(0);
  expect(backend.stats.jobPollCalls).toBe(0);
});

it("opens learning directly when the prefetched snapshot exists", async () => {
  backend = makeBackend({ withSnapshot: true });
  renderPage();
  expect(await screen.findByRole("heading", { name: /概念导入/ })).toBeInTheDocument();
  expect(backend.stats.generationCalls).toBe(0);
});
```

- [ ] **Step 2: 运行 Web 测试确认失败。**

Run: `pnpm test -- tests/web/version-learning-page.test.tsx tests/web/syllabus-course-page.test.tsx tests/web/course-detail-page.test.tsx`

Expected: FAIL because `VersionLearningPage` currently calls `startGeneration` after the session 404 and recursively polls `getJob`.

- [ ] **Step 3: 删除 VersionLearningPage 的首次触发和 `pollJob`。**

挂载时先读取版本状态；已有快照才创建 session。没有快照时：

- `queued/running`：显示“内容正在后台生成，请稍后从课程总览进入”；
- `failed`：显示失败原因和返回课程总览入口；
- `not-started`：显示“尚未开始生成”并提供返回课程总览入口；总览页对该状态提供手动「开始生成」按钮（调用 scheduler 幂等入口，用户显式操作——审批条件 4：运行期调度失败无 Job 的课程不需重启即可自救）；页面自身绝不自动触发。

保留已存在 session 的断点恢复，不把“无快照”误当成可以发起生成。

- [ ] **Step 4: 更新课程大纲页和课程详情页。**

激活成功后展示 v1 的预生成状态；删除“激活后仍可微调”的 UI。课程详情页使用一次性 `versionStatuses` 响应展示状态和失败 Job，重试按钮调用原 Job retry 端点。不要把重试实现回接到 `startGeneration`。

- [ ] **Step 5: 更新 Web 测试夹具与可访问文案。**

固定生成状态、jobId、errorCode 的夹具，断言页面只显示状态，不触发隐藏网络调用；为生成中、失败、重试和快照已就绪分别保留清晰的 `role="status"`/`role="alert"`。

- [ ] **Step 6: 运行 Web 回归与类型检查。**

Run: `pnpm test -- tests/web && pnpm typecheck`

Expected: PASS；学习页所有既有 Activity、锚点题、AI 判定和完成流程测试继续通过。

- [ ] **Step 7: Commit。**

```powershell
git add apps/learning-studio/src/web/pages/VersionLearningPage.tsx apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx apps/learning-studio/src/web/pages/CourseDetailPage.tsx apps/learning-studio/src/web/api/learning-client.ts apps/learning-studio/tests/web
git commit -m "feat: remove lazy generation from learning pages"
```

## Task 5: 存量课程补偿调度、全链路验收与文档收口

**Files:**

- Modify: `apps/learning-studio/src/server/app.ts`
- Modify: `apps/learning-studio/src/modules/generation/version-prefetch.ts`
- Modify: `apps/learning-studio/src/modules/generation/generation-service.ts`
- Create: `apps/learning-studio/tests/acceptance/eager-version-generation.test.ts`
- Modify: `apps/learning-studio/tests/acceptance/slice-sb.test.ts`
- Modify: `apps/learning-studio/tests/acceptance/slice-sd.test.ts`
- Modify: `apps/learning-studio/README.md`
- Modify: `docs/superpowers/progress/2026-09-24-eager-version-generation-progress.md`

**Interfaces:**

- Consumes: 当前 syllabus pointer、Version snapshots、GenerationJobStore business identity 查询、`VersionPrefetchScheduler.schedule`。
- Produces: 启动时一次性补偿扫描，以及完整的激活 → v1 → v1 完成 → v2 流程验收证据。

- [ ] **Step 1: 写完整链路失败验收。**

```ts
it("activation schedules v1, learning never schedules it, completion schedules v2", async () => {
  const activated = await activateFinalSyllabus(app, courseId);
  expect(activated.firstVersionPrefetch.status).toBe("queued");

  await waitForJobToSucceed(activated.firstVersionPrefetch.jobId);
  await learnAndCompleteVersion(app, courseId, "v1");

  const statuses = await app.inject({ method: "GET", url: `/api/courses/${courseId}/versions` });
  expect(statuses.json().versions).toEqual(expect.arrayContaining([
    expect.objectContaining({ blueprintId: "v1", hasSnapshot: true, completed: true }),
    expect.objectContaining({ blueprintId: "v2", generationStatus: "queued" })
  ]));
  expect(await countGenerationJobs(courseId, "v1")).toBe(1);
  expect(await countGenerationJobs(courseId, "v2")).toBe(1);
});
```

- [ ] **Step 2: 运行验收确认旧时序仍然失败。**

Run: `pnpm test -- tests/acceptance/eager-version-generation.test.ts tests/acceptance/slice-sb.test.ts tests/acceptance/slice-sd.test.ts`

Expected: FAIL before the new scheduling and page changes because activation creates no Job and page navigation creates the v1 Job.

- [ ] **Step 3: 实现存量课程补偿扫描。**

启动恢复在现有 generation recovery 之后读取每门当前激活大纲：若不存在任何快照、无同身份 Job 且存在首个 blueprint，则调用 scheduler；若已有失败 Job，只保留失败状态，不自动无限重试。扫描必须幂等且不能覆盖已有快照。

- [ ] **Step 4: 完善失败/重试验收。**

覆盖 v1 失败后仍能看到课程；retry 原 Job 后成功；v1 完成后 v2 调度失败不影响 v1 完成；服务重启后 queued/running Job 仍由既有 generation recovery 接管；**not-started 且无 Job 的课程经总览页手动「开始生成」恢复**（幂等：再点不建第二个 Job）。

- [ ] **Step 5: 更新 README 与进度记录。**

明确新的产品规则：激活即冻结、激活后预生成 v1、完成后预生成下一版、学习页不触发生成、Job 异步失败不回滚主线；**成本提示明示**——激活即预生成意味着每门课激活即消耗一次真实生成（即使用户从不学习），这是产品取舍。progress 记录测试数字、真实 provider 验收结果和已知限制。

- [ ] **Step 6: 运行全量门禁。**

Run:

```powershell
pnpm test
pnpm typecheck
pnpm build
```

Expected: all commands exit 0；默认跳过的 real-provider 用例单独按 `.env` 配置执行。

- [ ] **Step 7: 执行真实 provider 验收。**

Run:

```powershell
$env:LEARNING_STUDIO_REAL_AI="1"
pnpm vitest run tests/manual/real-provider-mainchain.test.ts
```

补充真实走查：确认大纲激活后 v1 Job 已存在；进入 v1 页面不新增 generation 请求；完成 v1 后 v2 Job 已存在；生成失败时课程状态可重试。

- [ ] **Step 8: Commit。**

```powershell
git add apps/learning-studio/src/server/app.ts apps/learning-studio/src/modules/generation apps/learning-studio/tests/acceptance apps/learning-studio/README.md docs/superpowers/progress/2026-09-24-eager-version-generation-progress.md
git commit -m "feat: prefetch versions outside learning pages"
```

## Verification Gates

1. 激活大纲后 `fineTune` 与二次激活均被 `SYLLABUS_LOCKED` 拒绝。
2. 激活成功后 v1 只有一个稳定业务身份 Job；重复请求、重启、响应丢失均不重复生成。
3. v1 完成后 progress/session/review 先成功落盘，再在锁外创建 v2 Job。
4. 学习页挂载不会调用 `POST /versions/:blueprintId/generation`，也不会启动 Job 轮询。
5. v1/v2 生成失败均可从课程级状态入口重试原 Job；失败不撤销已完成主线状态。
6. 存量课程有明确补偿路径；启动恢复和生成 Job 的既有崩溃对账测试不回归；运行期调度失败无 Job 的课程可经总览页手动入口恢复（幂等）。
6a. HTTP `POST /generation` 对外语义逐字节不变（fail-fast 503 / 幂等 / retry / `SYLLABUS_CHANGED`），预生成的 persist-then-fail 不泄漏到 HTTP 路径。
7. `pnpm test`、`pnpm typecheck`、`pnpm build` 全绿；真实 provider 主链完成新增时序验收。

## Execution Handoff

执行方式裁定（2026-09-24 审批）：**subagent-driven**，逐任务实现；Task 2（冻结语义 + slice-sa 重写）、Task 3（锁外调度）、Task 4（学习页职责削减）为固定复核暂停点，Task 5 全量门禁 + 真实 provider 验收后收口。审批条件 1–4 已修订入本计划（slice-sa 纳入文件地图与 Task 2、generateOutlineFromContract 冻结、locked 涟漪与重放调度、not-started 手动自救入口）；执行前不再需要二次确认语义。
