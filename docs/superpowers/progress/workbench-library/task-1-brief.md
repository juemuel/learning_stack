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

## Task 1：只读记录 API、持久发布回链及提示词规则

**Files:** 创建 src/shared/workbench-library-contracts.ts；创建 src/modules/prompts/workbench-library-{service,routes}.ts；修改 prompt-flow-store.ts、workbench-candidate-store.ts、server/app.ts；修改 defaults/accepted.json、defaults/development.json；创建 activity-checkpoint-guidance.ts；测试 tests/prompts/workbench-library.test.ts、progressive-checkpoints.test.ts。

**Interfaces:**
- `WorkbenchPublication`: flowId/outputHash/title/createdAt/state(pending|completed)/result(WorkbenchPublishResult|null)/availability(available|missing|unknown)。不含 candidate/raw/key。
- `WorkbenchFlowSummary`: flowId/title/startedAt/status(FlowStatus|unavailable)/flowKind/startNodeId/actualAICalls/source({courseId,title,blueprintId}|null)/publications/issue(string|null)。不可读字段可为 null。
- `WorkbenchFlowPage`: `{records:WorkbenchFlowSummary[],nextCursor:string|null}`；输入 `{limit?:number,cursor?:string,query?:string,status?:FlowStatus}`，默认 limit30，上限100。
- `WorkbenchCourseOrigin`: `{courseId,flowId,title}`；只来自已完成且正式目标存在的真实发布关系，404/不存在关联返回 origin:null，不信任 query。
- GET `/api/prompt-workbench/flows` → page，GET `/api/prompt-workbench/flows/:flowId/publications` → `{publications}`，GET `/api/prompt-workbench/courses/:courseId/origin` → `{origin:WorkbenchCourseOrigin|null}`。
- `withProgressiveCheckpointGuidance(bundle:PromptBundle):PromptBundle`：只更新 activity draft/editor/assessment guidance，3–4递进、生活化、契约优先；幂等、保留其余 parts/layout/schema；供内置 defaults 生成及根代理冲突保护迁移使用，不在请求时暗中追加。

- [ ] 行为测试先 red：稳定分页/非法游标/搜索状态筛选、unavailable单条、GET无mutation无AI无raw、pending/multiple/missing发布、可信origin、来源课程显示。
- [ ] 实现摘要读取：目录严格 flowId，验证 ledger identity/hash 和 snapshot，不依赖完整step/raw读取；打开 detail 保留原全面验证。摘要排序时间+id稳定，cursor严格校验，query/status筛选作用全记录后分页。
- [ ] 发布凭据沿用 hash 校验；单记录损坏显式 issue；completed 检查目标存在才可跳转；pending没有正式成功入口。列表和origin不调用resume。
- [ ] 注册独立 library routes/app wiring，错误明确，原 GET flow详情/candidate/publish 兼容。
- [ ] prompt 行为测试：真实构建 draft/editor/assessment 请求含渐进默认和契约优先；修订函数幂等且不改 schema/layout；旧冻结 bundle仍可验证；例外不修改loadBudget/题型。更新 editable guidance及两份内置默认，不额外调用 AI、不硬塞题。
- [ ] targeted Vitest + server tsc；保存 before/after 和 red/green日志；独立子代理审阅/修复复审。


