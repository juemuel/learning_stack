# Task 1 brief
Read spec: D:/proj/learning_stack/docs/superpowers/specs/2026-10-09-prompt-flow-trial-design.md
## Global Constraints

- 默认 adaptive-activity 只生成选中版本的一个 Activity；完整链 5、条件成立最多 6 次 AI，compat-version 明确标为兼容整版且最多 3 次。各 AI 节点仅调用一次，无 provider retry、自动修正或嵌套外呼。
- 同一 compilePromptRequest、生产解析/整形与质量 helper 共用；最小提取纯函数并由原生产调用方使用，保持旧 golden 与生产调用预算。
- 不 approve、不发布、不答题、不标完成，不读取正式学员历史；unknown evidence/单 Activity 局部门/semantic not-run 明确展示。
- 独立单节点 API/DTO/行为继续保留；PromptBundle schema1 与 accepted hash 不变；transfer 配置独立冻结、CAS 与 immutable revision。
- 默认版本/slot 索引0；未知总数为 null，越界真实失败；后槽须显式 independent-seed，不假造依赖完成。
- start custom/schema/完整计划交叉字段、safeOps 白名单在预约前校验；draft repairable object 可进 editor，坏 JSON/空对象不行，最终 gate 不可跳过。
- callStarted/request 落盘才外呼，原 raw 先留存；同 key 同体回放、异体409；重启 interrupted，无自动恢复外呼；未知 POST 仅显式同 key 原体确认。
- 实际 activeStep/edge、真实 input/output/hash 驱动界面，不编造百分比或 ETA；读取中断停动画；reduced-motion；刷新仅 GET。
- 源码仅 C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack（分支 codex/adaptive-activity-learning）；D 路径放审阅/验收资料。不覆盖运行中的 dist/web，隔离 build 后安全更新4450。


## Task 1: 后端声明式处理、正式适配复用与持久流程执行

**Files:**
- Create: src/shared/prompt-flow-contracts.ts
- Create: src/modules/prompts/prompt-flow-registry.ts, prompt-flow-transfer-config.ts, prompt-flow-transfers.ts, prompt-flow-store.ts, prompt-flow-service.ts, prompt-flow-routes.ts, defaults/flow-transfers.json
- Modify: src/server/app.ts；src/modules/adaptive/ai-adaptive-generator.ts（纯 helper 最小 export）
- Modify: src/modules/syllabus/ai-contract-generator.ts, ai-learning-design-generator.ts, ai-outline-generator.ts；src/modules/generation/oneshot-version-generator.ts（必要纯适配提取并原生产调用方共用）
- Test: tests/prompts/prompt-flow-transfers.test.ts, prompt-flow-store.test.ts, prompt-flow-service.test.ts, prompt-flow-routes.test.ts；必要原适配回归。

所有路径相对 apps/learning-studio；每文件单职责，避免执行器/持久 store/配置解释器糅成一文件。

**Interfaces:**
- Consumes: PromptBundle/PromptSnapshot、compilePromptRequest、现有 gateway.complete、正式 schemas/gates/helpers；规格§6全部路由。
- Produces: 规格§6 `FlowStartInput`, `FlowPreview`, `FlowRun`, `FlowStepRecord`, `FlowTransition`, `FlowTransferBundle`, `FlowTransferRevision`, `FlowSelections`，以及 `FlowWorkspace`（registry/allowed-starts/默认与active/draft/history/白名单/provider）和 `FlowStepDetail`（实际input/output/request/raw/changes/gate/hash）。DTO 导出为唯一前后端契约。
- `PromptFlowService.open({root,gateway,model}): Promise<PromptFlowService>`；root 为 runtimeRoot/prompt-workbench，内部 flow-config 与 flows 分目录。
- Service methods: `workspace()`, `saveDraft(input)`, `activate(input)`, `restore(input)`, `preview(input: Omit<FlowStartInput,'clientRequestId'>)`, `processingPreview(input)`, `start(input:FlowStartInput)`, `get(flowId:string)`, `step(flowId:string,stepId:string)`；均 Promise、响应依规格§6。
- `registerPromptFlowRoutes(app:FastifyInstance, service:PromptFlowService):Promise<void>`；app 将同一 trialGateway/model 注入，不让浏览器串单节点 API 代跑 flow。
- 实现者在 task report 锁定 DTO 全字段、service signatures 与所有 pure helper 导出/共用位置，供 Task2使用，不能让前端猜字段。

- [ ] **Step 1: TDD RED 测试固定流程与配置真执行。** 默认完整 adaptive gateway 恰好5次，条件符号6次，compat3次；每下游请求包含上游唯一 marker；processing preview 与执行同输入同输出。改变 userBrief 合法源为 competencyGoal 后下游 request 真变化。非法 path/op/target/额外字段及保护字段覆盖400；后槽/越界、冲突原请求/计划、known evidence在可判定时零预约零外呼。
- [ ] **Step 2: 跑上述测试确认预期功能缺失而失败，保存实际 red.txt。** 命令 `pnpm exec vitest run tests/prompts/prompt-flow-*.test.ts --maxWorkers=2`（PowerShell 使用明确展开文件列表）。
- [ ] **Step 3: 实现 shared DTO、固定 registry、默认 transfer JSON与解释器，提取共用正式纯 helper。** learning-design-materialize须正式 schema/外层contract拒绝及 references sourceLabels 回填，模型不同 userSources不得传下游。完整 plan 先 versionTeachingPlanSchema，validatePlan只传 slots/requiredCoverage。只允许规格§5 typed映射；保护操作顺序、原请求和预算；处理配置可保存草稿/启用/恢复且实际执行，GET默认0写。
- [ ] **Step 4: TDD RED 耐久与故障。** deferred gateway期间变更调用者输入或配置，后续请求不漂移；same-key并发同flowId、异体409；关闭provider已有key可回看。重启 queued/running→interrupted且0新增调用；persist-before-call失败0gateway，raw原字节/hash留存，失败步骤后无下游。缺completionRule可修草稿进入editor；非法JSON/null/空对象不进入；final quality失败和assessment正文/coverage/题ID改变拒绝。
- [ ] **Step 5: 实现 store/reservation/snapshot/artifact与真实顺序执行。** 每步骤记录身份/真实耗时/状态；AI记录原请求和callStarted，raw先持久；处理中间输出及 gate结果真实留证。preflight inputs通过后才 reserve；service.start 不调用写课程服务。生成的未知选择器运行时检查，false assessment有具体 skipped reason。纯结构处理完成不将坏草稿标为合格教材。steps detail必须校验同run身份与hash，坏必需持久产物failclosed。
- [ ] **Step 6: 实现§6真实HTTP路由与app装配，运行 focused backend + 原prompt/适配golden/调用数相关测试和typecheck。** 命令 `pnpm exec vitest run tests/prompts tests/generation/oneshot-prompt-contract.test.ts tests/acceptance/prompt-workbench.test.ts --maxWorkers=2` 加 report 中列出的原适配测试；`pnpm typecheck`。要求exit0、原单节点行为不变、明确门 scope/semantic字段。保存green/typecheck日志和详细 task-1-report.md，无真实外呼、无服务启停、无 live dist build。
- [ ] **Step 7: 独立任务审阅及定点修复，PASS 后 root 本地提交。** 报告含完整可用DTO、路由例子、录制gateway夹具、callcounts、测试命令/结果。未PASS不得前端依赖不稳定字段。


