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

## Task 3：部署、真实样本与验收

**Files:** docs/superpowers/progress/workbench-library/{progress,acceptance-report}.md 及脚本/快照/实际AI/UI数据证据。

- [ ] 独立代码审阅通过后构建，核对 idle 后只重启确切 live4450 服务，保持原环境和240000ms进程超时、secrets不输出。
- [ ] 迁移 active/draft：先GET冻结原workspace；分别按Task1函数生成差异；save更新active基线→activate（expected revisions CAS）→保存更新原draft，任一步冲突停止覆盖并读取分析，不回退别人修改；所有快照留存，旧flow不动。
- [ ] 浏览旧成功flow：刷新后正式课程入口可见；历史→正式课程→返回记录走通，进度无改变。所有课程列表展示其它创建入口课程并准确显示关联能力。
- [ ] 桌面1280×800及1440×900测量，viewportheight≥70%；输入/配置覆盖不缩画布；窄屏可操作。记录库/刷新/切换working不丢失以UI测试和实页验证。
- [ ] 简单生活化需求基于合法来源真实生成，新flow至少3–4题，逐题读实际响应确认基础→应用→迁移/知识点分工，预览错对反馈；失败保留原文并解决，不手写样本。
- [ ] 只发布明确隔离验收课程（若所需），验证历史自动显示，源课程哈希不变；新教材不修改旧已发布snapshot。
- [ ] 更新Design/Plan/ledger，写具体测试/AI/布局数据、可验收链接与未来统一trace边界。独立最终审阅后完成。

