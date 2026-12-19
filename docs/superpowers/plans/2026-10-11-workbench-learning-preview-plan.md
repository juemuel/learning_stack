# Workbench Learning Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement and independently review the bounded backend/frontend tasks. User explicitly selected autonomous design → subagent review → plan → subagent review → implementation → acceptance; do not stop for repeated human approval.

**Status:** 完成；Design、Plan、前后端及真实导入独立审阅 PASS。实际 AI 预览/发布/正式首活动已走通。验收报告见 `../progress/workbench-learning-preview/acceptance-report.md`。

**Goal:** 工作台真实定稿可以进入正式样式的学习预览、试答、课程预览及确认发布；支持从已有课程冻结输入生成派生课程。

**Architecture:** 候选服务只从留存 flow 产物及可信来源读取；共享纯 Activity 展示；sourceRef 冻结上下文；显式导入在私有 staging runtime 构建完整正式包，adaptive 目录先 promote、完整 syllabus 目录最后原子提交，启动优先恢复 reservation。

**Tech Stack:** TypeScript、Fastify、Zod、React、Vitest，复用现有 SyllabusStore/ContractStore/AdaptiveStore/CourseLock。

**Spec:** [Design](../specs/2026-10-11-workbench-learning-preview-design.md)

## Global Constraints

- 所有产品代码在 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`；D 仅保存文档、证据、快照，C 没有 Git 元数据，不初始化仓库、不伪造提交。
- 写入 C 使用精确授权脚本/命令及 before 快照；不得打印 `.env` 或密钥。
- 不自动启用实验 prompt draft；不覆盖现有课程及进度。
- 预览 GET、刷新、试答零 AI、零正式会话/evidence/进度写入；独立 seed 不能伪装真实课程来源。
- 第一期仅发布新 adaptive-activity 课程，只导入首 slot，剩余教材标尚未生成。
- 后版本派生仅保留所选及后续版本，明确前序不纳入，不复制前序掌握证据。
- 前端正式学习 DTO 保持题目脱敏。候选 preview 接口可返回创作完整答案，不能混入正式 API。
- 发布始终服务端读取校验教材，按 clientRequestId 并发幂等，采用 expectedOutputHash；不接受教材 JSON。

## Review Focus

- 编辑续跑/自定义 JSON 含完整-looking 上下文仍缺可信完整大纲：可以预览活动，不能发布整课。
- 后版本派生首版本一致性：不生成被排除的前序版本，不复制已完成状态。
- 发布边界中断：半包不可见，启动先恢复候选后扫描正式 run，不重复 AI。
- 同键并发与结果未确认：只分配一个目标身份，同键不同请求拒绝。
- 页面切换与试答：产物切换清空旧答案，刷新无学习会话，正式页面答题/自动完成行为不变。

## Task 1：候选读取、来源冻结和正式导入

**Files:**
- Create: `src/shared/workbench-candidate-contracts.ts`
- Create: `src/modules/prompts/workbench-candidate-service.ts`
- Create: `src/modules/prompts/workbench-candidate-store.ts`
- Create: `src/modules/prompts/workbench-candidate-publisher.ts`
- Create: `src/modules/prompts/workbench-candidate-routes.ts`
- Modify: `src/shared/prompt-flow-contracts.ts`, `src/modules/prompts/prompt-flow-input.ts`, `prompt-flow-service.ts`, `prompt-flow-routes.ts`, `src/server/app.ts`
- Test: `tests/prompts/workbench-candidate.test.ts`, `workbench-candidate-publish.test.ts`, `workbench-course-source.test.ts`

**Interfaces:**
- `WorkbenchCourseSource`: courseId/title/available/reason/versions[{blueprintId,title}]。
- `FrozenWorkbenchSource`: sourceRef、source {courseId,title,syllabusRevisionId,contractRevisionId,blueprintId,excludedVersionIds}、startContext（PlanContext）及 derivedOutline。
- `WorkbenchCandidate`: flowId/outputHash/activityPayload（GeneratedActivity）/context（ActivityContext）/plan/source/course（完整 Contract、大纲；可为 null）/validation/publication {eligible:boolean,reasons:string[]}。
- `WorkbenchPublishInput`: clientRequestId、expectedOutputHash、title。
- `WorkbenchPublishResult`: courseId、syllabusRevisionId、blueprintId、runId、activitySnapshotId、courseUrl。
- `WorkbenchCandidateService.sources(): Promise<WorkbenchCourseSource[]>`、`freeze(input): Promise<FrozenWorkbenchSource>`、`candidate(flowId): Promise<WorkbenchCandidate>`、`publish(flowId,input): Promise<WorkbenchPublishResult>`、`startupRecovery(): Promise<void>`。
- FlowStart/Preview 可选 `sourceRef?:string`；sourceRef 在服务端验证并进入冻结 execution hash，旧 snapshot 不要求新增字段。PromptFlowService 提供只读 snapshot 读取，或通过依赖绑定已有 PromptFlowStore，不绕过校验。
- Shared DTO 可以细化复用当前已存在领域类型；签名和端点必须保持以上含义，Task 2 使用生成后的实际共享类型。

- [x] 先写用真实 store/flow fixture 的行为测试，观察 red：成功定稿 preview、失败/缺来源拒绝 publish、来源 freeze/篡改、真实并发同键发布、hash 冲突、每个持久边界中断恢复。
- [x] 实现候选读取：通过现有 flow read/detail/snapshot 验证 hash；从 actual final gate output/input 获取 payload/context；完整课程仅取本次真实已通过 Contract/Outline 或 sourceRef；验证匹配并重新运行相应 gate。后槽及 compat 明确 reasons。
- [x] 实现 sources/freeze：从服务端课程容器与目录读取合法已批准设计/当前大纲，冻结 immutable 包；从所选版本截断后续版本；PlanContext 无学员 evidence。可选 brief 是创作要求，不能取代冻结 Contract。来源合法 ID 严格校验。
- [x] sourceRef 流程验证要求 adaptive/activity-plan 起点，startContext 与被冻结结构相同；version selector 指向所选 blueprint；slot selector 首 slot。不得由任意客户端上下文恢复“可信”资格。
- [x] publisher：按 reservation 键先序列化/原子保留身份，构建私有 staging runtime；转换真实身份，校验 Contract/Outline/Plan/Activity；写 plan 与 activity 两个 succeeded job、frozen input、不可变 snapshot、session/runRef，保留实际 flow provenance/identity mapping。不得写伪造学习 evidence。
- [x] 在课程锁内 promote adaptive 后原子 rename syllabus 目录；核验已有目标，不覆盖；持久完成 reservation。startupRecovery 处理 pending 后才允许既有恢复扫描。不调用普通 activate、AI generator 或手写教材。
- [x] GET source/candidate、POST freeze/publish routes 加 strict schema 及可理解错误；app wiring 先构造服务，candidate recovery 最先运行。
- [x] 运行 targeted tests，要求全部通过且并发/中断/正式脱敏/首活动真实读取断言有证据。执行 server tsc。保存源码 before/after 与测试输出，不创建 Git 提交。
- [x] 独立子代理审阅 Task 1；阻断项修复并复核。

## Task 2：共享学习视图、预览页面及工作台入口

**Files:**
- Create: `src/web/components/ActivityTeachingView.tsx`
- Create: `src/web/pages/WorkbenchLearningPreviewPage.tsx`
- Create: `src/web/api/workbench-candidate-client.ts`
- Modify: `src/web/pages/VersionLearningPage.tsx`, `src/web/components/PromptFlowRunPanel.tsx`, `src/web/app/App.tsx`, 现有 web 样式文件
- Test: `tests/web/workbench-learning-preview.test.tsx`, `tests/web/workbench-source-input.test.tsx`（按项目测试目录现有习惯调整准确位置并记录）

**Interfaces:**
- `ActivityTeachingView` 消费 activity、脱敏显示题目、answers、outcomes、satisfiedBindings、busyBindingId 和 onAnswerChange/onSubmit；纯展示，无 LearningClient、sessionStorage 或生成副作用。
- 正式 ActivityQuestions 保留 submitAttempt/actionKey/settledAction/refresh，渲染调用共享组件；正文 TeachingSections 原样复用，必要时提取独立模块避免循环引用。
- `createWorkbenchCandidateClient()` 提供 sources/freeze/candidate/publish，使用 Task 1 DTO 和上述端点。
- Preview route `/author/prompts/flows/:flowId/preview`；返回工作台带原 flowId；状态以 flowId+outputHash 重置。

- [x] 写 red UI 行为测试：学习预览加载/客观题正确错误/自检/重置/flow 切换；确认发布前无调用；正式 mutation 不由预览触发；新来源选择自动准备 activity-plan 输入、普通用户无需 JSON。
- [x] 抽共享纯 Activity 展示，保持锚点顺序、五种题型、原正式提交及完成行为；相关现有正式页回归测试应通过。
- [x] 预览页面活动/课程视图：实际正文题目；本地 judgeAnswer 及实际 feedback；自检/回忆不当作正确；不调用 AI 增强判分；待生成 slot 只显示计划；缺课程来源显示解释。
- [x] 发布确认使用 eligibility+outputHash，明确发布为新课程和截断范围，成功链接正式 courseUrl；提交错误保留同 clientRequestId 以便确认结果，同键请求体冻结；输入修改须产生新 key。
- [x] 工作台支持新课程/已有课程来源，来源载入错误可重试；freeze 结果使用 sourceRef 和 PlanContext、设置版本选择；运行时冻结选择，切换课程不会污染已显示 flow 结果；定稿节点 prominent preview 入口，失败节点不可伪装成功。
- [x] 运行 UI/正式页相关测试，frontend/server tsc、vite build；保存快照及日志。
- [x] 独立子代理审阅 Task 2 与跨模块集成，修复阻断项并复核。

## Task 3：实际服务、真实 AI 与验收资料

**Files:**
- Create: `D:/proj/learning_stack/docs/superpowers/progress/workbench-learning-preview/acceptance-report.md`
- Create: 同目录 scripts、源码快照、flow/API/store/browser 证据及 `progress.md` ledger。

**Interfaces:** 使用 Task 1/2 完成 API 和当前 live4450，不操作其它用户服务；只发布明确命名“工作台学习预览验收”的新课程。

- [x] 全局审阅通过后构建并重启确切 live launcher，保持 secrets 不输出、240000ms 进程超时；检查健康。
- [x] 浏览现有真实 final flow `flow-da243e40-aecd-4eae-9684-2b27f8debb5a` preview，检查教材/试答/重置；前后比对正式 sessions/evidence/progress 无变化。其上游缺完整 provenance 时发布禁用原因准确。
- [x] 通过页面选择已有合法课程及首版本，用简短需求真实运行 ActivityPlan→Draft→Editor→Final。保留每步输入输出、prompt/hash、raw 与失败。若失败，针对真实问题修复并重跑，直到成功；不以手写样本替代。
- [x] 浏览活动及课程预览；实际提交确认发布为隔离验收课程。核查 syllabus/contract/plan/snapshot 完整、正式身份映射、1 个活动已生成而其余待生成、真实首活动可显示、没有预置 completed evidence、源课程未改变、重复发布返回同课程。
- [x] 浏览回工作台和新正式课程入口，确认结果/学习样式一致。运行完成所需一次适当相关回归，记录具体通过数量，问题及可验收 URL。
- [x] 写验收报告，更新 design/plan 状态及 ledger；向用户提供可点击预览与正式课程入口及简短操作顺序。教学质量由用户实际内容验收，不夸大自动检查范围。


