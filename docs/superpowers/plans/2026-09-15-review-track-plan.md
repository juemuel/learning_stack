# Review Track（S-D）Implementation Plan

> **状态（2026-09-23 收口确认）：已完成。** Task 1–7 全部落地（执行前计划校对 452ae2f2；任务提交 49375dce…d51ca11d）；验收 `tests/acceptance/slice-sd.test.ts` 与全量回归通过，详见 spec 状态行。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 [2026-09-15-review-track-design.md](../specs/2026-09-15-review-track-design.md)（2026-09-15 修订版，批准基线）交付复习分轨：Version 完成生成复习任务（标记先行 + 启动恢复补齐）→ 复习 API → 错题/闭卷回忆 UI → mastered/needs-review → 确定性调度；与主线完全解耦。

**Architecture:** 新增 `modules/review/`（ReviewStore / ReviewService / scheduler / rebuild / routes）；`judgeAnswer` 与 `sanitizeQuestion` 从 `learning-service.ts` 私有实现抽出为 `shared/question-judging.ts`（学习侧复用，行为不变）。`LearningService.completeVersion` **已持有课程锁**（CourseLock 非重入，嵌套 `withLock` 必死锁）：锁内钩子 `createReviewItemsFromSession` 是普通方法、内部禁止 `withLock`；独立复习端点由 `ReviewService` 各自带锁。复习项创建遵循**标记先行**：先落 `rebuild/<courseId>/<snapshotId>.json`，全部项持久化成功才删标记；失败留给 `startupReviewRecovery` 按自然键幂等补齐。存储延续文件模式：`.learning-studio/review/`。不引入 SQLite、不生成新题、不动 `data/`。

**Tech Stack:** TypeScript 7, Node.js 24, Zod 4, Fastify 5, Vitest 4, React 19 + React Router 7（沿用现栈）。

**Spec:** docs/superpowers/specs/2026-09-15-review-track-design.md

## 计划校对（2026-09-21，开工前）

计划定稿于 2026-09-15，早于契约化改造（d1ba5958…3f19d608）。按当前代码树校对两处，均为执行层微调，不改变任何设计裁定：

1. **测试种子必须走完整契约链**（影响 Task 4/5/6/7 的种子代码）：Version 生成现在要求当前大纲修订绑定**仍为当前生效**的已批准 Contract revision（否则 409 `CONTRACT_NOT_APPROVED`，spec 2026-09-21 §13.3）。凡需要「可完成 Version」的测试种子，一律复用现行模式 `contract/generate → approve → syllabus/generate → activate → 版本生成`（服务层等价链见 tests/learning/learning-service.test.ts 的 `makeHarness`；HTTP 链见 slice-sb 的 `seedActivatedCourse`）。
2. **复习 schema 不感知 contractRevisionId**（影响 Task 2）：快照 manifest 现携带 `metadata.contractRevisionId`（WriteSnapshotInput 必填、读取可选以兼容旧快照）。ReviewItem 与 rebuild 标记的 schema 明确排除该字段——复习锚定自然键 (courseId, sourceSnapshotId, questionId)，恢复时经 `VersionStore.readSnapshot` 取 content/questions，不校验契约溯源。

执行方式：本会话环境无 superpowers 技能包，按 executing-plans 同语义逐任务执行（红-绿-提交，每任务独立提交并保持全套测试 + typecheck 通过，复核点按 Verification Gates 全量检查）。

## Global Constraints

1. 复习与主线双向解耦：复习项存在与否不影响主线生成/学习/解锁；主线代码只通过完成钩子单向派生。
2. **锁纪律**：`createReviewItemsFromSession` 只能被已持锁的 completeVersion 调用，内部不得再调 `withLock`（CourseLock 非重入）；独立复习端点各自 `withLock`（spec §4/§8）。
3. **标记先行**：rebuild 标记写入成功之前不创建任何复习项；标记删除只发生在全部项持久化成功之后（spec §4/§4.1）。
4. 题目视图一律 `sanitizeQuestion`；正确答案/accepted 不出服务端（同 §14.4）。
5. 复习题唯一来源 = 原快照题目（questionId + sourceSnapshotId 定位），不生成新题。
6. 调度时间可注入（`now: () => Date`），测试不睡眠。
7. 复习 attempt 只写 ReviewSession，不追加 LearningSession（分域）；结果映射按 spec §4.0/§5 两张表。
8. `data/` 只读；courseId 路径参数沿用 slug 字符集拦截。
9. 每个任务独立提交，保持全套测试 + typecheck 通过。

## 文件地图

### 新增

```text
src/shared/question-judging.ts   # judgeAnswer + sanitizeQuestion（自 learning-service 抽出，纯函数）
src/modules/review/
├── review-schema.ts             # ReviewItem / ReviewSessionRecord Zod schema + id 工厂
├── review-store.ts              # items|sessions|rebuild 三目录原子读写
├── scheduler.ts                 # 间隔阶梯（1/3/7/14 封顶）+ mastery 状态推进（常量已裁定）
├── item-creation.ts             # createReviewItemsFromSession（锁内钩子，无 withLock）+ rebuild 补齐共用核心
├── rebuild.ts                   # 标记读写 + startupReviewRecovery
├── review-service.ts            # 队列、会话、作答、聚合（独立端点，自带 withLock）
└── review-routes.ts             # §6 API 表
src/web/pages/ReviewCoursePage.tsx      # 队列摘要 + 两个入口
src/web/pages/ReviewSessionPage.tsx     # 闭卷回忆会话页
tests/review/*.test.ts                   # 每任务配套测试
```

### 修改

```text
src/modules/learning/learning-service.ts   # 改用 shared/question-judging；completeVersion 锁内调用钩子（注入）
src/server/app.ts                          # 装配 Review 模块 + startupReviewRecovery（generation 之后）
src/web/pages/SyllabusCoursePage.tsx       # 掌握摘要 + 复习入口（替换 disabled 提示）
src/web/pages/VersionLearningPage.tsx      # 完成弹层指向复习入口
src/web/app/App.tsx                        # /review 路由
```

## Task 1: 抽出共享判定模块（行为不变）

- [x] 写回归前置：现有 learning 测试套件在抽取前后必须全绿（先跑一遍留基线）。
- [x] 将 `judgeAnswer`、`sanitizeQuestion`（及 SanitizedQuestion 类型）从 `learning-service.ts` 移入 `src/shared/question-judging.ts`；learning-service 改为导入，导出面保持兼容。
- [x] typecheck + 全套测试通过后提交。零行为变化是本任务唯一验收。

## Task 2: ReviewItem/ReviewSession 数据模型、存储与 rebuild 标记

- [x] 写失败测试 `tests/review/review-store.test.ts`：item 原子写/读/更新；session 写读；自然键 `(courseId, sourceSnapshotId, questionId)` 查重；标记写/读/删；目录布局断言。
- [x] 实现 `review-schema.ts` + `review-store.ts`（模式对齐 LearningStore：mkdir + atomicWriteJson）。
- [x] 提交。

## Task 3: 调度器与掌握状态机

- [x] 写失败测试 `tests/review/scheduler.test.ts`：判对阶梯推进（1/3/7/14 封顶）；passStreak≥3 → mastered；判错 → needs-review + 清零；时钟注入断言 `nextReviewAt`。
- [x] 实现 `scheduler.ts`（纯函数：`(item, result, now) => item'`；结果映射按 spec §4.0 复习提交期表：correct→pass、incorrect→gap-found、self-checked→自评值、recalled→pass）。
- [x] 提交。

## Task 4: 创建钩子 + 启动恢复（锁内、标记先行、幂等补齐）

- [x] 写失败测试 `tests/review/item-creation.test.ts`：
  - 错题 + reviewable 题按 spec §4.0 映射创建（incorrect→wrong-answer/gap-found；correct/self-checked/recalled→reviewable/null）；
  - **标记先于任何 item 写入**（stub store 首写抛错 → 无 item 文件、有标记文件）；
  - 同题去重；complete-version 幂等重放零新增；
  - 部分项失败 → 主线完成仍成功 + 标记留存；
  - `startupReviewRecovery`：缺失项幂等补齐 → 标记删除 → 无重复；无会话/快照的孤儿标记保留 + 告警；重复恢复零写入。
- [x] **锁纪律断言**：静态检查 `item-creation.ts` 与 `rebuild.ts` 中不出现 `withLock` 调用（`expect(source).not.toContain("withLock")` 类文本断言）；恢复器自身按 courseId 逐个 withLock 在 `rebuild.ts` 外层（app.ts 装配或入口包装）实现并注释说明。
- [x] 实现 `item-creation.ts`（实时创建与恢复补齐共用同一核心函数）+ `rebuild.ts`；`learning-service.ts` 注入钩子（completeVersion 锁内、进度落盘后）；`app.ts` 在 generation 恢复后追加 `startupReviewRecovery()`。
- [x] 全套回归（SB 验收必须仍绿——钩子默认装配后 Fake 链路行为不变，仅新增 review/ 目录）。
- [x] 提交。

## Task 5: 复习 API（队列 + 会话 + 作答 + 聚合）

- [x] 写失败测试 `tests/review/review-routes.test.ts`：
  - summary/queue 只含到期项，脱敏无正确答案；
  - POST sessions（Idempotency-Key 同键重放原会话；mode=wrong-answer 不受到期约束；空队列 404 REVIEW_QUEUE_EMPTY；≤20 上界）；
  - attempts 服务端判题（复用共享 judgeAnswer）、推进 scheduler、ReviewItem 落盘、全答完自动闭合；
  - 归属校验（跨会话 item 提交 404）；
  - mastery 独立端点按 Version 聚合（已裁定：不并入 overview）。
- [x] 实现 `review-service.ts` + `review-routes.ts`（端点方法各自 `withLock`）；`app.ts` 注册。
- [x] 提交。

## Task 6: 错题/闭卷回忆 UI + 课程页接入

- [x] 写失败测试 `tests/web/ReviewCoursePage.test.tsx` / `ReviewSessionPage.test.tsx`：入口按钮状态（有到期/错题可点）；闭卷逐题作答与即时反馈；结束汇总；SyllabusCoursePage 掌握摘要替换 disabled 提示；VersionLearningPage 完成文案指向复习。
- [x] 实现两个页面 + 路由 + 文案更新。
- [x] 提交。

## Task 7: 验收与文档

- [x] 端到端验收测试 `tests/acceptance/slice-sd.test.ts`：Fake 生成器全链（完成含错题的 v1 → 复习项生成 → 到期队列 → 复习会话判对×3 → mastered → 错题重练判错 → needs-review）+ 主线解耦断言 + **恢复场景**（制造部分失败标记 → 重建 server → 启动恢复补齐）。
- [x] README：运行时布局补 `review/`（含 `rebuild/` 标记目录与启动恢复顺序）；MVP 边界章节把「完整复习分轨」从排除项移入已支持；移除两处「后续切片提供」提示的说明。
- [x] 真实 provider 验收脚本补一个可选场景（复习链路，仍默认跳过）。
- [x] 全套测试 + typecheck + build + 真实验收（如环境可用）→ 提交。（真实外呼验收保留用户显式开启：`LEARNING_STUDIO_REAL_AI=1`，与仓库惯例一致）

## Verification Gates

1. **去重门：** 同一 (courseId, snapshot, questionId) 永不产生第二个 ReviewItem；完成重放与恢复补齐均零新增。
2. **恢复门：** 任意写盘点失败 → 标记留存；重启后缺失项补齐、标记删除；孤儿标记保留告警（spec §9.6）。
3. **锁门：** 钩子/补齐核心源码无 `withLock`（静态断言）；completeVersion → 钩子全链无死锁回归（spec §9.7）。
4. **解耦门：** 有/无复习项，主线行为逐字节一致（SB 验收快照不变）。
5. **脱敏门：** 复习 API 任何响应不含 correctChoiceId(s)/accepted。
6. **调度门：** 阶梯与状态机全部由注入时钟断言，无真实延迟依赖；映射遵循 spec §4.0/§5 两张表。
7. **回归门：** 全套测试 + typecheck + build 通过；slice-sb 验收不改动语义；Task 1 抽取零行为变化。
