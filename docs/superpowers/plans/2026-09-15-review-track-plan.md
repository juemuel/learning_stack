# Review Track（S-D）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 [2026-09-15-review-track-design.md](../specs/2026-09-15-review-track-design.md) 交付复习分轨：Version 完成生成复习任务 → 复习 API → 错题/闭卷回忆 UI → mastered/needs-review → 确定性调度；与主线完全解耦。

**Architecture:** 新增 `modules/review/`（ReviewStore / ReviewService / scheduler / routes），复用学习侧 `judgeAnswer` 与 `sanitizeQuestion` 判定脱敏；`LearningService.complete-version` 在锁内追加复习项创建钩子。存储延续文件模式：`.learning-studio/review/<courseId>/{items,sessions}/`。不引入 SQLite、不生成新题、不动 `data/`。

**Tech Stack:** TypeScript 7, Node.js 24, Zod 4, Fastify 5, Vitest 4, React 19 + React Router 7（沿用现栈）。

**Spec:** docs/superpowers/specs/2026-09-15-review-track-design.md（待设计审批；批准前不得开工）

## Global Constraints

1. 复习与主线双向解耦：复习项存在与否不影响主线生成/学习/解锁；主线代码只通过完成钩子单向派生。
2. 题目视图一律 `sanitizeQuestion`；正确答案/accepted 不出服务端（同 §14.4）。
3. 复习题唯一来源 = 原快照题目（questionId + sourceSnapshotId 定位），不生成新题。
4. 调度时间可注入（`now: () => Date`），测试不睡眠。
5. 复习 attempt 只写 ReviewSession，不追加 LearningSession（分域）。
6. `data/` 只读；courseId 路径参数沿用 slug 字符集拦截。
7. 每个任务独立提交，保持全套测试 + typecheck 通过。

## 文件地图

### 新增

```text
src/modules/review/
├── review-schema.ts        # ReviewItem / ReviewSessionRecord Zod schema + id 工厂
├── review-store.ts         # items/<id>.json + sessions/<id>.json 原子读写
├── scheduler.ts            # 间隔阶梯（1/3/7/14 封顶）+ mastery 状态推进
├── review-service.ts       # 任务生成钩子、队列、会话、作答、聚合
└── review-routes.ts        # §6 API 表
src/web/pages/ReviewCoursePage.tsx      # 队列摘要 + 两个入口
src/web/pages/ReviewSessionPage.tsx     # 闭卷回忆会话页
tests/review/*.test.ts                   # 每任务配套测试
```

### 修改

```text
src/modules/learning/learning-service.ts   # complete-version 锁内复习项创建钩子（注入 ReviewService）
src/server/app.ts                          # 装配 ReviewStore/Service/Routes
src/web/pages/SyllabusCoursePage.tsx       # 掌握摘要 + 复习入口（替换 disabled 提示）
src/web/pages/VersionLearningPage.tsx      # 完成弹层指向复习入口
src/web/app/App.tsx                        # /review 路由
```

## Task 1: ReviewItem/ReviewSession 数据模型与存储

- [ ] 写失败测试 `tests/review/review-store.test.ts`：item 原子写/读/更新；session 写读；自然键 `(courseId, sourceSnapshotId, questionId)` 查重；目录布局断言。
- [ ] 实现 `review-schema.ts` + `review-store.ts`（模式对齐 LearningStore：mkdir + atomicWriteJson）。
- [ ] typecheck + 单测通过后提交。

## Task 2: 调度器与掌握状态机

- [ ] 写失败测试 `tests/review/scheduler.test.ts`：判对阶梯推进（1/3/7/14 封顶）；passStreak≥3 → mastered；判错 → needs-review + 清零；时钟注入断言 `nextReviewAt`。
- [ ] 实现 `scheduler.ts`（纯函数：`(item, result, now) => item'`）。
- [ ] 提交。

## Task 3: 复习任务生成钩子（Version 完成）

- [ ] 写失败测试 `tests/review/review-item-creation.test.ts`：错题 + reviewable 题创建；同题去重；complete-version 幂等重放不重复；创建失败不阻断主线完成（stub store 抛错 → 完成仍成功 + 日志）。
- [ ] `learning-service.ts` 完成 Version 的锁内调用注入的 `createReviewItems(courseId, snapshot, attempts)`；`app.ts` 装配。
- [ ] 全套回归（SB 验收必须仍绿——复习钩子默认装配后 Fake 链路行为不变，仅新增 items 目录）。
- [ ] 提交。

## Task 4: 复习 API（队列 + 会话 + 作答 + 聚合）

- [ ] 写失败测试 `tests/review/review-routes.test.ts`：
  - summary/queue 只含到期项，脱敏无正确答案；
  - POST sessions（Idempotency-Key 同键重放原会话；mode=wrong-answer 不受到期约束；空队列 404 REVIEW_QUEUE_EMPTY；≤20 上界）；
  - attempts 服务端判题（复用 judgeAnswer）、推进 scheduler、ReviewItem 落盘、全答完自动闭合；
  - 归属校验（跨会话 item 提交 404）；
  - mastery 按 Version 聚合。
- [ ] 实现 `review-service.ts` + `review-routes.ts`；`app.ts` 注册。
- [ ] 提交。

## Task 5: 错题/闭卷回忆 UI + 课程页接入

- [ ] 写失败测试 `tests/web/ReviewCoursePage.test.tsx` / `ReviewSessionPage.test.tsx`：入口按钮状态（有到期/错题可点）；闭卷逐题作答与即时反馈；结束汇总；SyllabusCoursePage 掌握摘要替换 disabled 提示；VersionLearningPage 完成文案指向复习。
- [ ] 实现两个页面 + 路由 + 文案更新。
- [ ] 提交。

## Task 6: 验收与文档

- [ ] 端到端验收测试 `tests/acceptance/slice-sd.test.ts`：Fake 生成器全链（完成含错题的 v1 → 复习项生成 → 到期队列 → 复习会话判对×3 → mastered → 错题重练判错 → needs-review）+ 主线解耦断言（存在复习项时 v2 照常）。
- [ ] README：运行时布局补 `review/` 目录；MVP 边界章节把「完整复习分轨」从排除项移入已支持；移除两处「后续切片提供」提示的说明。
- [ ] 真实 provider 验收脚本补一个可选场景（复习链路，仍默认跳过）。
- [ ] 全套测试 + typecheck + build + 真实验收（如环境可用）→ 提交。

## Verification Gates

1. **去重门：** 同一 (courseId, snapshot, questionId) 永不产生第二个 ReviewItem；完成重放零新增。
2. **解耦门：** 有/无复习项，主线行为逐字节一致（SB 验收快照不变）。
3. **脱敏门：** 复习 API 任何响应不含 correctChoiceId(s)/accepted。
4. **调度门：** 阶梯与状态机全部由注入时钟断言，无真实延迟依赖。
5. **回归门：** 全套测试 + typecheck + build 通过；slice-sb 验收不改动语义。
