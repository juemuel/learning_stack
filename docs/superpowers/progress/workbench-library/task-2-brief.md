# Workbench Library and Progressive Checkpoints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. 用户已授权持续 design → 独立审阅 → plan → 独立审阅 → 实现 → 验收；不重复人工审批。

**Goal:** 工作台以画布为主、提供持久历史与正式课程往返，普通新教学 Activity 默认生成 3–4 道渐进检查题。

**Architecture:** 新增只读 library 摘要服务，读取现有冻结 flow 和发布凭据；前端把输入/配置移到覆盖面板，左侧记录库独立滚动；真实发布来源提供可信内部回链。题量仅更新可编辑 prompt，契约与累计负荷优先，不新增 AI 调用。

**Tech Stack:** TypeScript / Fastify / Zod / React / Vitest。

**Spec:** [Design](../specs/2026-10-12-workbench-library-design.md)，独立审阅 PASS。

## Global Constraints

- 实际源码 C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio；没有 Git 元数据，不初始化、不虚构提交。D 保存完整证据和快照。
- 不覆盖现有教材、正式 session/progress/evidence；GET 不 AI、不恢复发布、不伪造历史节点。
- 每 Activity 默认 3–4 教学检查题，明确契约、题型空集、整版累计负荷优先；旧教材不加题量硬门槛。
- 桌面 1280×800 / 1440×900 默认收起创作面板后画布 viewport ≥70% 窗口高度；小屏独立滚动/抽屉。
- 当前查看记录、下一次需求、正在运行请求三者保持独立。unknown intent 的原 key/body 不因历史切换变化。
- active/draft 分别保留自身文本、schema、layout，其余提示词不覆盖。旧 flow frozen hash 不改。

## Review Focus

1. 历史中的单记录损坏不得断掉全部列表；摘要不读取/泄露 full raw。
2. 同 flow 多个正式发布及 pending/missing 不能被合并成虚假的单一可用课程。
3. unknown/running 请求在查看历史时不得失去原 key 或被历史 GET 污染。
4. 来回课程链接必须来自真实发布关系，不允许任意 URL/伪造 flow 参数。
5. 一题旧产物及空题型/累计负荷不足的契约继续合法，3–4 默认不应绕过真实契约。

## Task 2：左侧库、覆盖面板、课程往返

**Files:** 新增 src/web/api/workbench-library-client.ts，components/WorkbenchLibrary.tsx、WorkbenchCourseReturn.tsx；修改 PromptFlowRunPanel.tsx、PromptWorkbenchPage.tsx、WorkbenchLearningPreviewPage.tsx、CourseDetailPage.tsx、VersionLearningPage.tsx、styles.css；测试 tests/web/workbench-library.test.tsx、workbench-navigation.test.tsx 和现有工作台/预览测试。

**Interfaces:** `WorkbenchLibraryClient.records(input?,signal?)`、`.publications(flowId,signal?)`、`.origin(courseId,signal?)` 精确消费 Task1 DTO/端点。Library组件 onSelectFlow(flowId)、onChooseCourse(courseId)；返回组件仅可信 origin GET 后显示内部 link。

- [ ] 行为测试 red：列表分页/筛选/读取失败重试、选历史保留需求和prompt、过期响应不串flow、运行中切历史保持运行入口、unknown同key/body确认。
- [ ] topbar + leftlibrary + canvas + rightsidebar；input/config改覆盖式面板、独立滚动、关闭/Escape/focus归还；首次创作打开，运行或选择历史后收起。保留原simple输入和sourcepicker、原节点功能。
- [ ] 选择课程打开已有来源输入并预选course；没有本工作台trace明确文案，旧course-unavailable原因保留。列表可进入所有课程的正式入口，关联有真实记录的显示记录链接。
- [ ] 运行状态与selectedflow分离，在历史浏览期间当前inflight继续GET并有“返回正在运行记录”入口；unknown intent保留；切换历史无主动AI。
- [ ] selectedflow publications GET让工作台摘要/记录卡/预览刷新均有正式入口，多个发布分别显示。POST完成后刷新列表。pending仅状态说明。
- [ ] 正式课程总览与学习版本页 origin GET 显示返回创作记录；直达正式课程也可回真实origin，无关联不伪造。
- [ ] CSS 默认窗口达到70% viewport目标，输入/配置/库内部展开不挤画布；小屏抽屉可关闭，保留右侧宽度拖拽。
- [ ] targeted UI 回归 + 前后端 tsc + Vite build，独立前端/跨模块审阅和修复复审。保存快照/日志。


