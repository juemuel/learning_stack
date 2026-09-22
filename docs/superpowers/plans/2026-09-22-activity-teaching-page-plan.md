# Activity Teaching Page & Coach-Style Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落地已批准 design 的任务 A/B/C——学习页 Activity 轨道与单 Activity 退化、锚点题就地渲染（after-block）、主线 short-answer 的 AI 增强判定（`aiEnhanceFeedback`）。任务 D（`questions: min(0)`）延后至 backlog。

**Architecture:** 不改内容层级与 schema 主干。前端改动全部在 `VersionLearningPage` 展示层（轨道 = 现有 activityProgress 数据的导航视图；锚点题 = `placement.anchorBlockId` 的就地渲染）。后端唯一行为改动是 `submitAttempt` 重构为「课程锁外 rule 判定（+可选锁外 AI 判定）→ 锁内重读会话并落盘」，attempt 记录增加可选 `judgedBy`。AI 判定走既有 `AIGateway` 通道与 provider 装配模式，失败一律降级为 rule 结果，学习提交永不因 AI 失败报错。

**Tech Stack:** TypeScript 7, Node.js 24, React 19, Vitest 4（web 测试 jsdom per-file docblock）, 现有 `AIGateway` / `extractJson` / `CourseLock` / `LearningStore`。

**Spec:** [docs/superpowers/specs/2026-09-22-activity-teaching-page-design.md](../specs/2026-09-22-activity-teaching-page-design.md)  
**内容层级口径:** [apps/learning-studio/ARCHITECTURE.md](../../../apps/learning-studio/ARCHITECTURE.md)

## Design §13 六条裁定的落地决策

1. **AI 预算**：每次提交最多 2 次网关调用，且仅在解析失败（`INVALID_RESPONSE`，快速失败）时重试；网络/超时立即降级；单次超时沿用网关配置（默认 30s）。
2. **移动端轨道**：顶部 `Collapse`（复用 `src/web/ui/Collapse.tsx`）。
3. **已完成活动的锚点题回看**：维持现状（只显示内容块，不渲染题目）。
4. **`judgedBy` 不进复习轨统计**（复习轨保持 result 单口径，`item-creation.ts` 不改）。
5. **任务 D 延后**：本计划末尾写入 `docs/superpowers/backlog.md`，不在本切片实施。
6. **AI 反馈语言**：判定提示词要求「以学员答案的自然语言回复」，无 schema 改动。

## Global Constraints

- rule 判 correct 的提交零 AI 外呼；choice / self-check / recall-prompt / 空答案零外呼。
- AI 通道任何失败（未配置 / 网络 / 解析 / 超时）→ 降级为 rule 结果（`judgedBy: "rule"`），学习提交永不报错（与生成链路的 503 `AI_UNAVAILABLE` 语义**故意不同**）。
- AI 判定在课程锁外、落盘在课程锁内（锁内重读 session + `requireOpen` + `locateBinding` 后 append）。
- 学员答案原文与 AI 反馈均不落盘；attempt 只增可选 `judgedBy`，旧记录无字段 = rule，读取兼容。
- 旧快照（全 `activity-end`、无 `aiEnhance` 字段）渲染与判定结果逐字节不变。
- 不在服务代码引入学科分支或学科词表。
- 每任务先失败测试再实现；独立提交并更新 Progress。

## Review Focus

1. **锁外判定 / 锁内落盘的并发正确性**（Task 3）：AI 判定期间会话可能被并发修改，append 必须基于锁内重读的 session；快照不可变故 `locateBinding` 结果稳定。
2. **降级路径**（Task 3）：未配置 provider、judge 抛错、空答案——提交都成功且 `judgedBy: "rule"`。
3. **锚点题 DOM 顺序**（Task 2）：锚定题在锚定块之后、`activity-end` 题之前；已完成活动不渲染题目（现状锁定）。
4. **单 Activity 退化不破坏既有 2 活动测试**（Task 1）：`tests/web/version-learning-page.test.tsx` 既有 4 测试全绿。
5. **提示词契约**（Task 4）：`SYSTEM_PROMPT` 既有锁定串（16 类 block、5 类题型、binding 字段）一个不丢，只增不删。

## 文件地图

### 新增

- `apps/learning-studio/src/modules/learning/answer-judge.ts`：`AnswerJudge` 接口、`AiAnswerJudge`（gateway + extractJson + 校验 + 解析级重试）、`createAnswerJudgeFromEnv`、导出 `JUDGE_SYSTEM_PROMPT`。
- `apps/learning-studio/tests/learning/answer-judge.test.ts`
- `docs/superpowers/plans/2026-09-22-activity-teaching-page-plan.md`（本文件）
- `docs/superpowers/progress/2026-09-22-activity-teaching-page-progress.md`

### 修改

- `apps/learning-studio/src/shared/learning-contracts.ts`：`LearningAttemptRecord.judgedBy?: "rule" | "ai"`。
- `apps/learning-studio/src/modules/learning/learning-service.ts`：`LearningServiceDeps.answerJudge?`、`submitAttempt` 重构、`AttemptOutcome.judgedBy?`。
- `apps/learning-studio/src/server/app.ts`：`BuildServerOptions.answerJudge?` 注入缝 + env 装配。
- `apps/learning-studio/src/web/api/learning-client.ts`：`submitAttempt` 返回类型加 `judgedBy?: string`。
- `apps/learning-studio/src/web/pages/VersionLearningPage.tsx`：`ActivityRail`、单 Activity 退化、锚点题就地渲染、judgedBy 标注。
- `apps/learning-studio/src/web/styles.css`：`.version-learning` 作用域追加轨道样式。
- `apps/learning-studio/src/modules/generation/oneshot-version-generator.ts`：SYSTEM_PROMPT 结构规则段追加两条引导。
- `apps/learning-studio/tests/generation/oneshot-prompt-contract.test.ts`：新增锁定串。
- `apps/learning-studio/tests/learning/learning-service.test.ts`：`makeHarness` 参数化 + AI 判定 4 测试。
- `apps/learning-studio/tests/web/version-learning-page.test.tsx`：轨道 / 退化 / 锚点 3 组夹具与测试。
- `apps/learning-studio/README.md`：基线注记。
- `docs/superpowers/backlog.md`：任务 D 条目。

## 关键实现缝隙（已核实，执行时直接引用）

- `LearningServiceDeps` 位于 `learning-service.ts:21-35`；`AttemptOutcome` 在 `:39-43`；`submitAttempt` 在 `:144-186`（现状全程持锁，`courseIdOfSession` 在锁外取锁键）。可选 AI 缝先例：`GenerationServiceDeps.reviewer?`（generation-service.ts:27-42）。
- 路由层无需改动：`POST .../attempts` 直接透传 service 返回值（learning-routes.ts:82-89），无信封。
- `LearningStore` 无 zod 校验（`readJson as T`），`judgedBy` 字段自然透传；复习轨 `item-creation.ts` 只按 `result` 统计，不受影响。
- 装配模式：仿 `version-generator-provider.ts` 的三层规则，但**未配置 → null → 静默降级**（不是 503）。`BuildServerOptions` 显式注入缝先例：`outlineGenerator?: ... | null`（undefined = 从 env 装配，null = 保持 null）。
- web 测试模式：`// @vitest-environment jsdom` docblock + `import "@testing-library/jest-dom/vitest"` + `makeBackend()` fetch-stub + MemoryRouter 挂真实路由（version-learning-page.test.tsx:10-197）。`placement` 在 client DTO 中是 `unknown`，渲染层需窄化。
- 轨道布局先例：`.workspace-body` 的 `grid-template-columns: 216px minmax(0,1fr)` + `position: sticky`（styles.css:95-113）；移动端断点 `@media (max-width: 767.98px)`（:622）。
- 测试种子：`makeHarness`（learning-service.test.ts:35-80）经 Fake 契约链播种并触发 v1 生成；参数化注入自定义 `VersionGenerationStrategy` 即可产出带 `aiEnhanceFeedback: true` short-answer 的快照（`FakeVersionGenerator` 的 short-answer 分支硬编码 `aiEnhanceFeedback: false`，version-generator.ts:117-126，不改它）。

---

## Task 0: 计划与进度落盘 + 基线确认

**Files:**
- Create: `docs/superpowers/plans/2026-09-22-activity-teaching-page-plan.md`（本文件）
- Create: `docs/superpowers/progress/2026-09-22-activity-teaching-page-progress.md`

- [ ] **Step 1: 创建 Progress 初始记录。**

四任务全部标 `not-started`，记录验证命令（`pnpm test` / `pnpm typecheck` / `pnpm build`）与审阅暂停点（① Task 1+2 后视觉验收 ② Task 3 后降级/隐私复核 ③ 最终回归）。

- [ ] **Step 2: 基线回归。**

Run: `cd apps/learning-studio && pnpm test`

Expected: 全绿。若有红，先修复基线再进入 Task 1（不得把红测试带进本切片）。

- [ ] **Step 3: Commit。**

```powershell
git add docs/superpowers/plans/2026-09-22-activity-teaching-page-plan.md docs/superpowers/progress/2026-09-22-activity-teaching-page-progress.md
git commit -m "docs: activity teaching page plan and progress scaffold"
```

## Task 1: Activity 轨道与单 Activity 退化（纯前端）

**Files:**
- Modify: `apps/learning-studio/src/web/pages/VersionLearningPage.tsx`
- Modify: `apps/learning-studio/src/web/styles.css`
- Test: `apps/learning-studio/tests/web/version-learning-page.test.tsx`

**Interfaces:**
- `ActivityRail({ activities, progress, currentActivityId })`：内部组件；渲染三态项——`completed ✓`（button，`scrollIntoView` 到对应活动容器）/ `当前`（高亮）/ 未解锁（`aria-disabled`，仅标题）。
- 单 Activity 分支：`activities.length === 1` 时不渲染 rail、不渲染「进度 X/N 个活动已完成」计数。

- [ ] **Step 1: 写失败测试（多活动 → 轨道三态）。**

扩展 `makeBackend` 增加 3 活动夹具（act-1/act-2 已完成、act-3 当前）：断言轨道出现 3 项；已完成项可点；未解锁项 `aria-disabled` 且非 link/button；顶部显示进度计数。

```tsx
it("多活动版本渲染学习步骤轨道：已完成可回看、当前高亮、未解锁不可点", async () => {
  renderPage(threeActivityBackend);
  expect(await screen.findByRole("list", { name: /学习步骤/ })).toBeInTheDocument();
  expect(screen.getByText("v1-act-3").className).toContain("rail-current");
  expect(screen.getByText("v1-act-1")).toBeEnabled();
  const locked = screen.getByText("v1-act-未解锁项标题");
  expect(locked).toHaveAttribute("aria-disabled", "true");
});
```

- [ ] **Step 2: 写失败测试（单活动 → 退化）。**

单活动夹具：断言无轨道、无「1/1」计数、内容块直达；`content-read` 达成后直接出现「完成本版本」。

- [ ] **Step 3: 运行测试确认失败。**

Run: `pnpm test -- tests/web/version-learning-page.test.tsx`

Expected: FAIL，rail 不存在 / 计数仍显示。

- [ ] **Step 4: 实现 ActivityRail 与退化分支。**

- 活动容器加 `id={activity.id}`；rail 项点击 `document.getElementById(id)?.scrollIntoView({ behavior: "smooth" })`。
- 桌面：`.version-learning-body` 网格 `216px minmax(0,1fr)`（仿 `.workspace-body`）；`<768px` 断点收起为顶部 `Collapse`（summary「学习步骤 X/N」）。
- 单活动时整段 rail 与「进度 X/N」计数条件不渲染；学习流主体逻辑（currentActivity 计算、完成按钮）不动。

- [ ] **Step 5: styles.css 追加作用域样式。**

文件末尾 `/* ---- 版本学习页：步骤轨道 ---- */` 段，全部挂 `.version-learning` 前缀；复用 `:root` 既有变量。

- [ ] **Step 6: 聚焦测试 + typecheck + Progress + Commit。**

Run: `pnpm test -- tests/web/version-learning-page.test.tsx && pnpm typecheck`

```powershell
git add apps/learning-studio/src/web/pages/VersionLearningPage.tsx apps/learning-studio/src/web/styles.css apps/learning-studio/tests/web/version-learning-page.test.tsx docs/superpowers/progress/2026-09-22-activity-teaching-page-progress.md
git commit -m "feat: activity rail and single-activity layout in version learning page"
```

## Task 2: 锚点题就地渲染（纯前端）

**Files:**
- Modify: `apps/learning-studio/src/web/pages/VersionLearningPage.tsx`
- Test: `apps/learning-studio/tests/web/version-learning-page.test.tsx`

**Interfaces:**
- 渲染规则：当前活动的 contentBlocks 逐块渲染；每块后插入 `placement` 为 `{ anchorBlockId: 该块 blockId }` 的 bindings（同锚多题按 `order` 升序）；全部块之后渲染 `placement === "activity-end"` 的 bindings（现状位置）。
- 抽出 `BindingQuestion`（单 binding 渲染单元：题面 + 作答控件 + 提交 + 反馈），`ActivityQuestions` 改为按上述位置复用它。

- [ ] **Step 1: 写失败测试（锚点题 DOM 顺序）。**

夹具：act 含 3 块（block-a/block-b/block-c）+ 2 bindings——`{ anchorBlockId: "block-b" }` 与 `"activity-end"`。断言锚定题的 prompt 出现在 block-b 文本之后、block-c 之前；`activity-end` 题在 block-c 之后；两者均可作答。

```tsx
it("锚点题渲染在锚定块之后、activity-end 题在末尾", async () => {
  renderPage(anchoredBackend);
  const blockB = await screen.findByText(/锚定块 B/);
  const anchoredPrompt = await screen.findByText(/立即回忆/);
  const endPrompt = await screen.findByText(/收尾题/);
  expect(blockB.compareDocumentPosition(anchoredPrompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(anchoredPrompt.compareDocumentPosition(endPrompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
```

- [ ] **Step 2: 写失败测试（已完成活动不渲染题目，现状锁定）。**

两活动夹具推进到 act-2 后：断言 act-1 区域无任何「提交答案」按钮（防回归）。

- [ ] **Step 3: 运行测试确认失败。**

Run: `pnpm test -- tests/web/version-learning-page.test.tsx`

- [ ] **Step 4: 实现块序列渲染器。**

窄化 `placement`：`placement === "activity-end"` 或 `{ anchorBlockId: string }`（对未知形态按 activity-end 兜底，不崩）。已完成活动渲染路径不动（只渲染块）。既有 4 测试 + Task 1 的 2 测试必须保持绿（它们全是 activity-end，渲染结果应与现状一致）。

- [ ] **Step 5: 聚焦测试 + typecheck + Progress + Commit。**

Run: `pnpm test -- tests/web/version-learning-page.test.tsx && pnpm typecheck`

```powershell
git add apps/learning-studio/src/web/pages/VersionLearningPage.tsx apps/learning-studio/tests/web/version-learning-page.test.tsx docs/superpowers/progress/2026-09-22-activity-teaching-page-progress.md
git commit -m "feat: render anchored question bindings inline after their blocks"
```

**▶ 审阅暂停点 ①：轨道 + 锚点渲染完成，视觉验收（`pnpm dev` 走一遍多活动与单活动课程）。**

## Task 3: AI 增强判定（后端）

**Files:**
- Create: `apps/learning-studio/src/modules/learning/answer-judge.ts`
- Modify: `apps/learning-studio/src/shared/learning-contracts.ts`
- Modify: `apps/learning-studio/src/modules/learning/learning-service.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Modify: `apps/learning-studio/src/web/api/learning-client.ts`
- Test: `apps/learning-studio/tests/learning/answer-judge.test.ts`
- Test: `apps/learning-studio/tests/learning/learning-service.test.ts`

**Interfaces:**
- `AnswerJudgeInput = { prompt: string; acceptedValues: string[]; answer: string }`（Question schema 无"知识意图"字段，`knowledgePointIds` 是不透明 id 对判定无益——不引入派生字段，判定上下文 = 题面 + 参考答案 + 学员原文）。
- `AnswerJudgeVerdict = { verdict: "correct" | "incorrect"; feedback: string }`（feedback ≤ 2000 字符，校验拒绝越界）。
- `AnswerJudge = { judge(input: AnswerJudgeInput): Promise<AnswerJudgeVerdict> }`。
- `createAnswerJudgeFromEnv(env): AnswerJudge | null`——`aiGatewayConfigFromEnv` 为 null 时返回 null（服务层视为降级，不报错）。
- `LearningServiceDeps` 增 `answerJudge?: AnswerJudge | null`；`AttemptOutcome` 增 `judgedBy?: "rule" | "ai"`。

- [ ] **Step 1: 写失败测试（answer-judge 单元）。**

覆盖：合法 JSON verdict 解析通过；`verdict` 越界 / `feedback` 超长 / 非对象 → 抛 `AIGatewayError("INVALID_RESPONSE")` 并恰好重试 1 次（gateway `vi.fn` 断言调用次数）；`REQUEST_FAILED` 立即抛（无重试）。gateway stub 用既有 `stubGateway` 模式。

- [ ] **Step 2: 写失败测试（learning-service 集成）。**

`makeHarness` 参数化：`makeHarness({ versionGenerator, answerJudge })`——本地 fake generator 复制 `FakeVersionGenerator` 输出但把 short-answer 的 `aiEnhanceFeedback` 置 true、`accepted.values` 设为唯一精确串。四用例：

1. rule 判错 + stub judge 返回 `{ verdict: "correct", feedback: "…" }` → `result === "correct"`、`judgedBy === "ai"`、required 全对时 `activityCompleted === true`、attempt 记录含 `judgedBy: "ai"`。
2. judge `vi.fn` 抛错 → 提交成功、`result === "incorrect"`、`judgedBy === "rule"`、feedback 为 `question.feedback.incorrect`。
3. rule 判 correct（answer 命中 accepted）→ judge **零调用**（spy 断言）；single-choice 题零调用；空字符串答案零调用。
4. 锁语义：AI 判定挂起期间并发另一次同 session 提交可完成 → 两次 append 均落盘、顺序串行（可用 judge 内受控 promise 验证锁未被长持有，或退而断言两次 attempts 均存在且 lastActivityId 正确）。

- [ ] **Step 3: 运行测试确认失败。**

Run: `pnpm test -- tests/learning/answer-judge.test.ts tests/learning/learning-service.test.ts`

- [ ] **Step 4: 实现 `answer-judge.ts`。**

`JUDGE_SYSTEM_PROMPT`（导出，供 Task 4 契约测试锁定）：裁判角色；输入为题目/参考答案/学员原文；只输出 `{"verdict":"correct"|"incorrect","feedback":"…"}`；反馈为教练式（指出对的部分、纠正错的部分、给标准表述）、以学员答案的自然语言回复、不给多轮对话钩子。`AiAnswerJudge.judge`：`gateway.complete` → `extractJson` → 校验（verdict 枚举、feedback 非空 ≤2000）；仅 `INVALID_RESPONSE` 重试 1 次，其余错误直接抛。**不进锁、不落盘。**

- [ ] **Step 5: 重构 `submitAttempt`（锁外判定、锁内落盘）。**

```text
submitAttempt:
  courseId = courseIdOfSession(sessionId)            // 锁外（现状亦然）
  pre = loadSessionWithSnapshot(sessionId); requireOpen(pre.session)
  located = locateBinding(...); result = judgeAnswer(question, answer)
  eligible = question.type==="short-answer" && question.aiEnhanceFeedback===true
             && typeof answer==="string" && answer.trim()!==""
             && deps.answerJudge != null && result==="incorrect"
  if eligible: verdict = await answerJudge.judge(...)（锁外，try/catch 降级保持 rule 结果）
  return withLock(courseId, () => {
    { session, snapshot } = loadSessionWithSnapshot(sessionId)   // 锁内重读
    requireOpen(session); located2 = locateBinding(...)          // 快照不可变，结果稳定
    append attempt（含 judgedBy）→ 进度推进 → saveSession
    feedback = AI 反馈 ?? (self-check/recall ? "" : result==="correct" ? question.feedback.correct : question.feedback.incorrect)
    return { result, feedback, activityCompleted, judgedBy }
  })
```

`LearningAttemptRecord` / `AttemptOutcome` / `learning-client.ts` 的 `submitAttempt` 返回类型同步加可选 `judgedBy`。

- [ ] **Step 6: app.ts 装配。**

`BuildServerOptions.answerJudge?: AnswerJudge | null`（undefined = `createAnswerJudgeFromEnv(process.env)`，null = 保持 null）；LearningService 构造处透传。未配置 env 时学习链路行为与现状完全一致（既有测试构造 LearningService 不传 answerJudge 即覆盖该路径）。

- [ ] **Step 7: 聚焦测试 + typecheck + Progress + Commit。**

Run: `pnpm test -- tests/learning && pnpm typecheck`

```powershell
git add apps/learning-studio/src/modules/learning apps/learning-studio/src/shared/learning-contracts.ts apps/learning-studio/src/server/app.ts apps/learning-studio/src/web/api/learning-client.ts apps/learning-studio/tests/learning
git commit -m "feat: ai-enhanced short-answer judging with rule fallback"
```

**▶ 审阅暂停点 ②：AI 判定链路复核（降级路径、锁语义、答案/反馈不落盘）。**

## Task 4: judgedBy 标注 + 提示词引导 + 收尾

**Files:**
- Modify: `apps/learning-studio/src/web/pages/VersionLearningPage.tsx`
- Modify: `apps/learning-studio/src/modules/generation/oneshot-version-generator.ts`
- Test: `apps/learning-studio/tests/web/version-learning-page.test.tsx`
- Test: `apps/learning-studio/tests/generation/oneshot-prompt-contract.test.ts`
- Modify: `apps/learning-studio/README.md`
- Modify: `docs/superpowers/backlog.md`

- [ ] **Step 1: 写失败测试（judgedBy 标注）。**

`makeBackend` 的 attempts 端点返回带 `judgedBy: "ai"` → 反馈区出现「AI 判定」徽标；无字段 / `"rule"` → 不出现（仅 AI 时标注，实现取简）。

- [ ] **Step 2: 实现标注 + SYSTEM_PROMPT 引导。**

- `ActivityQuestions` 反馈区：`outcome.judgedBy === "ai"` 时附 `<span className="muted">· AI 判定</span>`。
- `SYSTEM_PROMPT` 结构规则段追加（**只增不删**，既有 16 类 block / 5 类题型 / binding 字段锁定串原样保留）：
  1. `placement` 用 `{ anchorBlockId }` 仅限「需要立即回忆的微型题」（假名辨认、公式代入、代码输出判断等），其余一律 `activity-end`；
  2. `aiEnhanceFeedback` 仅在契约评估允许自由文本作答时设 `true`，且 `feedback.incorrect` 应引导方向而非直接给出标准答案。

- [ ] **Step 3: 更新提示词契约测试。**

`oneshot-prompt-contract.test.ts` 增加对上述两条引导关键短语的 `toContain` 锁定（如「需要立即回忆」「引导」），并保持全部既有断言不变。

- [ ] **Step 4: 文档收尾。**

- README MVP 基线段注记：学习页步骤轨道/锚点题/AI 判定降级语义一句话。
- `docs/superpowers/backlog.md` 追加任务 D 条目（`questions: min(0)` 纯阅读小课程，含 design §7 要点）。

- [ ] **Step 5: 全量回归 + Progress 收尾 + Commit。**

Run: `cd apps/learning-studio && pnpm test && pnpm typecheck && pnpm build`

```powershell
git add apps/learning-studio/src apps/learning-studio/tests apps/learning-studio/README.md docs/superpowers/backlog.md docs/superpowers/progress/2026-09-22-activity-teaching-page-progress.md
git commit -m "feat: judged-by badge, prompt guidance and docs wrap-up"
```

**▶ 审阅暂停点 ③：最终回归后收口。**
