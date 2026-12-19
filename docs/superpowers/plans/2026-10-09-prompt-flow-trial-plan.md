# 流程试跑与可见结构处理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 在提示词工作台真正按固定流程推进，显示 AI 与结构处理节点的实际输入输出和流动动画，支持受校验的处理中间配置，保留独立单节点试跑。

**Architecture:** 后端固定 registry、正式纯 helper 与声明式 transfer 解释器组成隔离流程执行器。两个配置快照在启动时冻结，持久步骤与产物驱动前端；不调用会写正式课程的服务。后端 DTO 先定稿并通过独立审阅，再实施前端。

**Tech Stack:** 现有 Node/TypeScript、Fastify、Zod、文件原子持久化、React、原生 SVG/CSS；不新增依赖。

**Spec:** docs/superpowers/specs/2026-10-09-prompt-flow-trial-design.md（设计复核 design-review-final.md PASS）。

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

## Review Focus

1. 中途起点包含 blueprint/identity/plan/slot 或教学契约互相冲突：预约前拒绝而非覆盖修复，零外呼（Task1）。
2. 草稿不完整可修，最终输出仍有结构问题：编辑继续但最终失败，warning 与最终门分别留证（Task1/Task2）。
3. 配置切换、参数编辑或同 key 并发发生在 await 期间：快照不漂移、不多调用、不伪续跑（Task1/Task2）。
4. 输入仍未知、生成选择器越界及处理中间异常：真实停止、留上游产物，下游不补示例（Task1/Task2）。
5. 快速处理步骤轮询期间已结束，及步骤详情迟到：完整轨迹可回看，不能串 run/step，动画仅当前真值（Task1/Task2）。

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

- [x] **Step 1: TDD RED 测试固定流程与配置真执行。** 默认完整 adaptive gateway 恰好5次，条件符号6次，compat3次；每下游请求包含上游唯一 marker；processing preview 与执行同输入同输出。改变 userBrief 合法源为 competencyGoal 后下游 request 真变化。非法 path/op/target/额外字段及保护字段覆盖400；后槽/越界、冲突原请求/计划、known evidence在可判定时零预约零外呼。
- [x] **Step 2: 跑上述测试确认预期功能缺失而失败，保存实际 red.txt。** 命令 `pnpm exec vitest run tests/prompts/prompt-flow-*.test.ts --maxWorkers=2`（PowerShell 使用明确展开文件列表）。
- [x] **Step 3: 实现 shared DTO、固定 registry、默认 transfer JSON与解释器，提取共用正式纯 helper。** learning-design-materialize须正式 schema/外层contract拒绝及 references sourceLabels 回填，模型不同 userSources不得传下游。完整 plan 先 versionTeachingPlanSchema，validatePlan只传 slots/requiredCoverage。只允许规格§5 typed映射；保护操作顺序、原请求和预算；处理配置可保存草稿/启用/恢复且实际执行，GET默认0写。
- [x] **Step 4: TDD RED 耐久与故障。** deferred gateway期间变更调用者输入或配置，后续请求不漂移；same-key并发同flowId、异体409；关闭provider已有key可回看。重启 queued/running→interrupted且0新增调用；persist-before-call失败0gateway，raw原字节/hash留存，失败步骤后无下游。缺completionRule可修草稿进入editor；非法JSON/null/空对象不进入；final quality失败和assessment正文/coverage/题ID改变拒绝。
- [x] **Step 5: 实现 store/reservation/snapshot/artifact与真实顺序执行。** 每步骤记录身份/真实耗时/状态；AI记录原请求和callStarted，raw先持久；处理中间输出及 gate结果真实留证。preflight inputs通过后才 reserve；service.start 不调用写课程服务。生成的未知选择器运行时检查，false assessment有具体 skipped reason。纯结构处理完成不将坏草稿标为合格教材。steps detail必须校验同run身份与hash，坏必需持久产物failclosed。
- [x] **Step 6: 实现§6真实HTTP路由与app装配，运行 focused backend + 原prompt/适配golden/调用数相关测试和typecheck。** 命令 `pnpm exec vitest run tests/prompts tests/generation/oneshot-prompt-contract.test.ts tests/acceptance/prompt-workbench.test.ts --maxWorkers=2` 加 report 中列出的原适配测试；`pnpm typecheck`。要求exit0、原单节点行为不变、明确门 scope/semantic字段。保存green/typecheck日志和详细 task-1-report.md，无真实外呼、无服务启停、无 live dist build。
- [x] **Step 7: 独立任务审阅及定点修复，PASS 后 root 本地提交。** 报告含完整可用DTO、路由例子、录制gateway夹具、callcounts、测试命令/结果。未PASS不得前端依赖不稳定字段。

## Task 2: 流程控制、处理中间节点配置与真实流动动画

**Files:**
- Create: src/web/api/prompt-flow-client.ts；src/web/components/PromptFlowRunPanel.tsx, PromptFlowExecutionCanvas.tsx, PromptFlowStepDetails.tsx（必要 hook 单独拆分）
- Modify: src/web/pages/PromptWorkbenchPage.tsx, src/web/styles.css；必要现有 canvas props 小幅扩展但保留旧行为。
- Test: tests/web/prompt-flow-client.test.ts, prompt-flow-run-panel.test.tsx, prompt-flow-execution-canvas.test.tsx；tests/web/PromptWorkbenchPage.test.tsx。

**Interfaces:**
- Consumes: Task1 shared DTO/registry/白名单和真实 `/api/prompt-workbench` flow routes；现有工作台 working prompt bundle 与节点独立试跑、resize handle。
- Produces: `createPromptFlowClient()` typed API 对应Task1 service；`PromptFlowRunPanel({promptBundle}: {promptBundle:PromptBundle})` 作为工作台独立区，处理配置/起点/流程run状态由该区拥有；组件拆分与 JSX props 写入report。流程图层与原9node提示词图显式切换，处理节点不能伪造PromptNodeId。

- [x] **Step 1: TDD RED 用户启动和恢复。** 明确选择adaptive/compat、合法起点、example/custom；预算未知数按服务器preview展示。点击启动立即submitting、禁重复、冻结两个bundle；unknown显式同key原体确认；刷新flowId只GET、不POST；trialId和flowId状态模式明确。
- [x] **Step 2: 实现 typed client 与流程控制条。** 起点/分支来自registry，preview零AI；seedHistory可选JSON入口来源清楚，example起点可查看复制为custom编辑；版本/槽selector编辑实际transfer配置，默认index0。工作台dirty prompt使用当前working内容冻结，不自动activate。独立“当前节点1次试跑”保留原样。
- [x] **Step 3: TDD RED 真实轨迹、processing配置及异步风险。** 固定 server activeStep/edge驱动动画；AI/process/condition/gate/seeded/skipped区分。实际处理input/output/hash可看，safeOps修改预览/保存/启用真正调用对应接口；409保留本地编辑；dirty变化不改运行快照。旧run/step detail迟到不串内容，GET中断停止active动画、显式GET重读，无自动POST；unmount清理计时/poll。草稿diagnostics ok:false显示warning并交编辑修复。
- [x] **Step 4: 实现固定流程执行画布及详情。** 单独registry图层包含处理节点，可拖动/缩放/fit；用实际stepId查详情；当前显示流程与工作台提示词图明确。side宽度可拖动且焦点/关闭可用，当前步骤每秒真实等待、终态服务器duration冻结，快速处理步骤仍可轨道回看。conditional skipped静态虚线/理由，reduced-motion关闭边/节点动画，阶段live与计时分开。
- [x] **Step 5: 跑focused web、typecheck与隔离build。** `pnpm exec vitest run tests/web/prompt-flow-*.test.* tests/web/PromptWorkbenchPage.test.tsx tests/web/prompt-flow-canvas.test.tsx tests/web/prompt-trial-progress.test.tsx tests/web/prompt-client.test.ts --maxWorkers=2`（展开确定文件）；`pnpm typecheck`；`pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/isolated-web`。实际 RED/GREEN/build日志与task-2-report.md含React计时清理/状态权威性检查，无真实AI或运行dist覆盖。
- [x] **Step 6: 独立任务审阅及修复，PASS 后 root 本地提交。** 最终源停写后root全量测试一次；后续修复仅相关复测，不将修前全量冒充修后结果。

## Root acceptance and delivery

- [x] 最终源码停写后 `pnpm test -- --maxWorkers=2`（如脚本参数透传不符则 `pnpm exec vitest run --maxWorkers=2`）全量一次，保存实际 exit/数量。`pnpm typecheck`；web 隔离 Vite build 与 `pnpm exec tsc -p tsconfig.server.json --outDir .superpowers/prompt-flow-trial/isolated-server` 两端构建记录。server 输出在 app 内隔离目录便于解析现有 node_modules，不覆盖运行 dist/server。以异 cwd 导入该 server 输出运行 buildServer 的真实 HTTP smoke，检查新 flow-workspace/preview 路由及静态 import 默认 flow-transfers JSON 装载；明确检查生成 JSON 随产物存在，不能只测试 tsx 源码。
- [x] 按1037c652到最终源码range生成独立whole-review包；已审任务结果不重复全套，聚焦交界/遗漏；发现问题由相应实现者修并定点复审。
- [x] 隔离端口4451、隔离runtime、显式录制延迟gateway，正式生成器禁用。真实HTTP链通过默认5calls及中途editor起点，变更合法映射影响下游。保留实际raw、处理前后input/output、预算/条件skip/格式失败；这是软件演示，不是真实AI教学样本。
- [x] 浏览器验默认起点→真实flow steps/edge动画→处理详情→配置编辑保存/预览→冻结/终态→刷新0POST。检查失败不补样本、独立trial仍1call、手机390无全页横溢、键盘/resize/reduced-motion、日志。源码build更新时重启隔离服务刷新缓存HTML。
- [x] 验正式既有文件hash与所有jobs/单节点trial/flows均终态；若存在用户正在运行则等待终态再更新。精确核验node.exe/原脚本/4450监听PID，stop→merge新index/assets保留旧hash文件→原env/原脚本恢复，严禁新配置自动启用或自动流程外呼。检查health/原HTTPhash、accepted/default/draft与既有数据无修改，formal browser仅GET。
- [x] 上述停服窗口同时同步本次通过 smoke 的匹配 server 构建文件及默认 JSON 到 dist/server，合并文件不递归删旧目录。当前4450原启动方式是 `pnpm exec tsx scripts/start-cfa-learning.ts ... 4450`，它读取最新源码 API；恢复这一方式并验证新API，而非假定该服务使用 package start。另保留匹配 dist/server 供正常 package start，避免以后启动新网页配旧后端。
- [x] 落D和源码docs验收/操作demo/处理默认配置路径与review报告，更新usage；原始测试证据不改字节。提交本地、不push/merge，正式4450保持，关闭本轮隔离4451。

**验收操作demo：** 工作台切“流程试跑”→默认adaptive+course-contract+示例→预览范围与最多6次→显式运行→点结构处理查看输入/输出→点AI结果。再次从activity-editor+示例预览，仅剩1/最多2次；改 outline brief 映射到 competencyGoal 后另开新流程比较下游实际请求。现有“试跑当前节点”继续仅测试该AI节点。

完成记录：设计/计划与各源审阅已通过；软件实测与正式接入见 docs/superpowers/progress/prompt-flow-trial/acceptance.md。全量测试为前端修复前1257PASS/5skip；修复后8文件87聚焦PASS，手机CSS修复另做实际浏览器复测，不冒称最终全量重跑。
