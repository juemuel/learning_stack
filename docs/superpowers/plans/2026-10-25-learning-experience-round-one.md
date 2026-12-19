# Learning Experience Round One Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 交付真实数据驱动的今日学习、误区档案和分区导航。

**Architecture:** 新建共享 DTO 与只读聚合服务，复用 SyllabusService、LearningService、ReviewService。React 页面消费聚合 API，复习与生成保持原有流程。

**Tech Stack:** 现有 TypeScript / React / Fastify / Vitest；无新依赖。

**Spec:** `docs/superpowers/specs/2026-10-25-learning-experience-round-one-design.md`

## Global Constraints

- 仅在 D 工作区修改源码及执行包命令；data 只读，正式 runtime/.env 不改，不停止 4450。
- 只读查询零 AI 外呼、零学习状态写入；档案复用现有脱敏题目，不暴露答案、Evidence 或判题载荷。
- 继续学习始终选择首个未完成章节，未就绪时引导课程总览。
- 不新增时长估算、掌握率或错误原因推断；支持部分失败和重试。
- 保留现有未提交修改；本轮交付文件供审阅，不混合提交现有工作。

## Review Focus

- 单课异常：其他课程与有效复习数据仍然可用，未知数不能展示成零。
- 已掌握错题：档案保留历史，默认待巩固视图排除它，计数不混用。
- 原题缺失：档案保留记录但不假造正文或答案。
- adaptive 无快照但 ready：直接学习可用；普通生成中：引导总览。
- `/review` 与工作台 preview：工作区切换及移动导航正确。

### Task 1: Read-only services and HTTP contracts

**Files:** 新增 `src/shared/learning-home-contracts.ts`、`src/modules/learning/learning-home-service.ts`、`src/modules/learning/learning-home-routes.ts`；修改 review-service/review-routes/server/app；新增 `tests/learning/learning-home.test.ts`、`tests/review/mistake-archive.test.ts`。

**Interfaces:** `LearningHomeService.getHome(): Promise<LearningHomeDTO>`；`ReviewService.mistakes(courseId): Promise<MistakeArchiveDTO>`。DTO 定义课程、下一章就绪、独立复习可用状态、脱敏错题及复习历史。

- [x] 写首个未完成章节、部分失败、复习计数、空课程回归，运行并观察失败。
- [x] 写真实 ReviewStore/快照隔离数据的档案回归：原题脱敏、通过/不足历史、已掌握保留、缺失原题保留；运行并观察失败。
- [x] 实现服务、路由和装配；聚合不执行生成或学习写操作。
- [x] 运行 `pnpm exec vitest run tests/learning/learning-home.test.ts tests/review/mistake-archive.test.ts`，预期全部通过。

### Task 2: Daily home, mistake archive and workspace navigation

**Files:** 新增 `src/web/api/learning-home-client.ts`、`src/web/pages/LearningHomePage.tsx`、`src/web/pages/MistakeArchivePage.tsx`；修改 `src/web/app/App.tsx`、`src/web/styles.css`；新增两页 tests，更新 App.test.tsx。

**Interfaces:** 读取 Task 1 DTO 与只读端点；使用现有 `/learn/courses/...`、`/review/courses/.../sessions/wrong-answer` 路由。

- [x] 先写首页继续学习/等待状态/错误重试、档案筛选/空态/部分失败、导航分区行为测试，运行并观察失败。
- [x] 实现 API client、两页与响应式导航；顶部学习切换为 `/learn`，保留原课程地址。
- [x] 运行新页面、App、原课程/复习页回归，预期全部通过。

### Task 3: Integration verification and handoff

**Files:** 更新本计划进度及 `docs/superpowers/progress/2026-10-25-learning-experience-round-one.md`，按验证结果修正本轮文件。

**Interfaces:** 整体入口 → 首页 → 学习/复习；档案 → 来源及错题重练。

- [x] 完成一次独立代码审阅，修复影响功能的问题并跑对应回归。
- [x] 运行 `pnpm test`、`pnpm typecheck`、`pnpm build`，记录真实结果。
- [x] 用隔离数据启动临时验收服务，检查桌面与移动页面；不重启正式服务。
- [x] 更新进度与本计划复选框，交付文档链接、功能入口、验证及剩余边界。
