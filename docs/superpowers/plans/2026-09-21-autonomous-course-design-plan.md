# Autonomous Course Design Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将课程创建改为“用户只提供课程主题，AI 推导并持久化课程教学设计 Contract，用户确认后再生成大纲与 Version”的流程。

**Architecture:** 在现有 `LearningDesignContract → Outline → Version` 链路前增加持久化的课程 Contract 层。Contract Draft 独立存储在课程目录中，批准后形成不可变 `contractRevisionId`；SyllabusRevision 和 VersionSnapshot manifest 都绑定该 revision。旧 `userBrief` 请求保持兼容，但新 UI 只要求一个自然语言 seed。

**Tech Stack:** TypeScript 7, Node.js 24, Zod 4, Fastify 5, React 19, React Router 7, Vitest 4, 现有 `AIGateway`、`SyllabusStore`、`GenerationService`。

**Spec:** [docs/superpowers/specs/2026-09-21-autonomous-course-design-design.md](../specs/2026-09-21-autonomous-course-design-design.md)

## Global Constraints

- 用户最小输入：一个自然语言课程主题/意图；其他字段全部可选。
- AI 负责推导课程重点、学习顺序、教学方法、评估和掌握规则。
- 用户确认发生在 AI 生成 Contract Draft 之后，不在生成前填写课程设计。
- Contract 作为生成权威；大纲和 Version 不得各自重新设计教学规则。
- 不在服务代码中增加 CFA、JLPT、Python 等学科分支或学科词表。
- Contract Draft 与 ApprovedContract 必须独立于 SyllabusDraft 持久化，支持重启恢复。
- VersionSnapshot manifest 必须记录 `contractRevisionId`，并在写入和读取时校验绑定关系。
- `CourseIntent.inferredDomainMode` 与 Contract `courseMode` 不要求字面相等；差异记录为 unresolved，不触发服务分支。
- `LearningDesignContract` 必须包含 `interactionPolicy` 和 `masteryPolicy`；旧数据在读取边界合成固定通用默认值，新课程不得依赖该兼容默认。
- 不修改 legacy `data/` 文件、LearningSession 协议、快照目录主路径或 ReviewSession 实现。
- AI provider 不可用时保持 `AI_UNAVAILABLE`，不得回退正式 Fake 内容。
- 每个代码任务先写失败测试，再实现最小改动；每个任务独立提交并更新 Progress。

## Review Focus

1. **已确认 Contract、尚无大纲**：重启后 Contract 仍可读取，不能丢失或被迫重新生成。测试归属 Task 2、Task 3。
2. **同一课程多次 Contract revision**：旧 Version 继续绑定旧 revision，新 Version 只能绑定当前已批准 revision。测试归属 Task 4、Task 5。
3. **模板污染**：生产质量门只做 Contract 内部自洽检查；generic/exam-prep/language/programming 夹具验证跨学科不继承未声明内容。测试归属 Task 3、Task 6。
4. **Intent mode 与 Contract mode 不同**：记录 unresolved，不硬失败，也不进入服务端分支。测试归属 Task 2。
5. **旧 API/历史 revision**：旧 `userBrief` 和无 Contract revision 的历史包仍可读取；新生成不得伪造历史绑定。测试归属 Task 2、Task 5。

## 文件地图

### 新增

- `apps/learning-studio/src/modules/syllabus/contract-store.ts`：课程 Contract Draft、current 指针和不可变 Contract revision 的原子存储。
- `apps/learning-studio/src/modules/syllabus/course-intent.ts`：`CourseSeed`、`CourseIntent`、假设、证据和未解决项类型。
- `apps/learning-studio/src/modules/syllabus/contract-generator.ts`：Contract 生成器接口和输入输出类型。
- `apps/learning-studio/src/modules/syllabus/ai-contract-generator.ts`：AI Contract 推导 Prompt、JSON 解析和 Schema 校验。
- `apps/learning-studio/src/web/pages/CourseContractPage.tsx`：Contract 摘要、假设、未解决项、确认和自然语言修改。
- `apps/learning-studio/tests/syllabus/contract-store.test.ts`：原子存储、重启恢复、revision 和指针测试。
- `apps/learning-studio/tests/syllabus/contract-generator.test.ts`：最小 seed、推断、mode 差异和 provider 失败测试。
- `apps/learning-studio/tests/acceptance/autonomous-course-design.test.ts`：seed → contract → approve → syllabus → version 的整链验收。
- `docs/superpowers/progress/2026-09-21-autonomous-course-design-progress.md`：任务进度、commit、验证命令和风险。

### 修改

- `apps/learning-studio/src/shared/syllabus-contracts.ts`：加入 CourseSeed/ContractDraft 元数据、Contract revision identity 和 Syllabus 绑定字段。
- `apps/learning-studio/src/shared/version-contracts.ts`：加入 `VersionSnapshotMetadata.contractRevisionId`。
- `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`：Contract、CourseIntent、revision manifest 和新请求 Schema。
- `apps/learning-studio/src/modules/syllabus/syllabus-store.ts`：接入 ContractStore 或其等价持久化边界，读取旧数据时保持兼容。
- `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`：拆分 Contract 生成/确认/大纲生成，保留旧输入兼容。
- `apps/learning-studio/src/modules/syllabus/syllabus-routes.ts`：增加 Contract 草稿、修改、确认和大纲生成路由。
- `apps/learning-studio/src/modules/syllabus/outline-generator.ts`、`ai-outline-generator.ts`：从 ApprovedContract 生成大纲，不再把 Contract 阶段隐藏成不可审阅的前置步骤。
- `apps/learning-studio/src/modules/generation/version-store.ts`、`generation-service.ts`：写入并校验 Contract revision 绑定。
- `apps/learning-studio/src/server/app.ts`：装配 ContractStore 并把同一实例注入 syllabus/generation。
- `apps/learning-studio/src/web/api/syllabus-client.ts`、`NlSyllabusCreatePage.tsx`、`App.tsx`：改为 seed → Contract 审阅流程。
- 相关 syllabus/generation/web/acceptance 测试和 `apps/learning-studio/README.md`。

## Task 1: 建立 Contract identity、CourseSeed 和独立存储模型

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/course-intent.ts`
- Create: `apps/learning-studio/src/modules/syllabus/contract-store.ts`
- Modify: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`
- Test: `apps/learning-studio/tests/syllabus/contract-store.test.ts`
- Create: `docs/superpowers/progress/2026-09-21-autonomous-course-design-progress.md`

**Interfaces:**
- `CourseSeed = { seed: string; references?: UserReference[]; source: "user" }`。
- `ContractDraftRecord = { courseId, seed, draftRevision, contract, assumptions, evidence, unresolved, updatedAt }`。
- `LearningDesignContract` 增加：`interactionPolicy: { pacing: string; attemptBeforeFeedback: boolean; progressionRule: string }` 和 `masteryPolicy: { completionEvidence: string[]; masteryEvidence: string[]; reviewTrigger: string; promotionRule: string }`。
- `ContractRevision = { contractRevisionId, courseId, revisionNumber, contract, seed, assumptions, evidence, unresolved, approvedAt }`。
- `ContractStore.readDraft/writeDraft/deleteDraft/readCurrentRevision/readRevision/writeRevisionPackage`。

存储布局固定为：

```text
.learning-studio/syllabus/<courseId>/contract/
  draft.json
  current.json
  rev-1/{manifest.json,content.json}
```

- [ ] **Step 1: 写失败测试，证明 Contract 可以在没有 SyllabusDraft 时持久化和恢复。**

```ts
it("persists a contract draft independently from syllabus draft", async () => {
  const store = new ContractStore(root);
  await store.writeDraft("cfa-level-2", makeContractDraft({ draftRevision: 0 }));
  expect(await store.readDraft("cfa-level-2")).toMatchObject({ courseId: "cfa-level-2", draftRevision: 0 });
  expect(await new ContractStore(root).readDraft("cfa-level-2")).not.toBeNull();
});
```

- [ ] **Step 2: 运行测试确认失败。**

Run: `pnpm test -- tests/syllabus/contract-store.test.ts`

Expected: FAIL because `ContractStore` and the new Contract draft types do not exist.

- [ ] **Step 3: 实现最小 ContractStore。**

复用 `atomicWriteJson`、`readJson`、现有 revision 包模式和 fail-closed 读取；Contract draft 使用原子单文件，ApprovedContract 使用不可变 rev-N 包和 current pointer。不要把 Contract 内容并入 `draft.json`。

- [ ] **Step 4: 添加 Zod schema 和 revision identity 校验。**

`contractRevisionId` 使用路径安全的不透明格式；读写时校验 courseId、revisionNumber、content hash 和 current pointer 一致性。Schema 将 `interactionPolicy` 与 `masteryPolicy` 设为新 Contract 必填；legacy parser 在缺失时注入：`attemptBeforeFeedback=false`、`pacing="stepwise"`、`progressionRule="complete-current-activity-before-next"`、`completionEvidence=["activity-completion"]`、`masteryEvidence=["explicit-review"]`、`reviewTrigger="incorrect-or-low-confidence"`、`promotionRule="completion-does-not-imply-mastery"`。`inferredDomainMode` 与 `courseMode` 差异只能进入 `unresolved`。

- [ ] **Step 5: 创建 Progress 初始记录并运行聚焦测试。**

Run: `pnpm test -- tests/syllabus/contract-store.test.ts && pnpm typecheck`

Expected: PASS；Progress 将 Task 1 标为 `done`，记录 commit 和命令。

- [ ] **Step 6: Commit。**

```powershell
git add apps/learning-studio/src/modules/syllabus apps/learning-studio/src/shared/syllabus-contracts.ts apps/learning-studio/src/modules/syllabus/syllabus-schema.ts apps/learning-studio/tests/syllabus/contract-store.test.ts docs/superpowers/progress/2026-09-21-autonomous-course-design-progress.md
git commit -m "feat: persist autonomous course design contracts"
```

## Task 2: AI Contract 推导与确定性 Contract Gate

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/contract-generator.ts`
- Create: `apps/learning-studio/src/modules/syllabus/ai-contract-generator.ts`
- Create: `apps/learning-studio/src/modules/syllabus/contract-quality-gate.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/outline-provider.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`
- Test: `apps/learning-studio/tests/syllabus/contract-generator.test.ts`
- Test: `apps/learning-studio/tests/syllabus/contract-quality-gate.test.ts`

**Interfaces:**
- `ContractGenerator.generate(input: { seed: CourseSeed }): Promise<ContractDraftRecord>`。
- `runContractQualityGate(input): { ok: true; issues: []; unresolved: UnresolvedItem[] } | { ok: false; issues: string[] }`。
- 初次生成只需要 `seed`；references 继续走现有有界 grounding 规则。

- [ ] **Step 1: 写失败测试。**

覆盖：一句 `"创建一门 CFA Level II 课程"` 可以触发生成；不提供重点字段仍返回 competency、progression、assessment 和 mastery；Contract mode 与 Intent mode 不一致产生 unresolved；Contract 阶段失败时 outline 阶段调用次数为 0；required/excluded 冲突被 gate 拒绝。

- [ ] **Step 2: 运行聚焦测试确认失败。**

Run: `pnpm test -- tests/syllabus/contract-generator.test.ts tests/syllabus/contract-quality-gate.test.ts`

Expected: FAIL because the separate Contract generator and gate do not exist.

- [ ] **Step 3: 实现通用 Contract Prompt 和解析。**

Prompt 只包含通用输出约束、CourseSeed、可选参考资料和学习设计原则；不包含 CFA/JLPT/Python 词表，不包含文件操作、`/course` 命令或旧聊天角色指令。

- [ ] **Step 4: 实现 Contract Gate。**

检查能力目标、能力动词、progression evidence、learningUnit、assessment、interactionPolicy、masteryPolicy、required/excluded 冲突、来源置信度和运行指令污染。生产逻辑不检查学科名称；跨学科污染由 Task 6 夹具验证。

Contract Gate 与现有 `runLearningDesignQualityGate` 分工明确：本 Task 的 Gate 只校验 Contract Draft 自身的字段完整性、策略一致性、来源诊断和运行指令污染；现有 Gate 保留在 Version/大纲上下文中，负责 Contract 与 VersionBlueprint、内容、Activity evidence 和 declared loadRules 的一致性，不重复做 Draft 必填检查。

- [ ] **Step 5: 运行测试、typecheck 并提交。**

Run: `pnpm test -- tests/syllabus/contract-generator.test.ts tests/syllabus/contract-quality-gate.test.ts && pnpm typecheck`

```powershell
git add apps/learning-studio/src/modules/syllabus apps/learning-studio/tests/syllabus
git commit -m "feat: infer course design contracts from minimal seeds"
```

## Task 3: SyllabusService 分阶段状态与 API

**Files:**
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-routes.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-store.ts`
- Modify: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-service.test.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-routes.test.ts`

**Interfaces:**
- `generateContract(seed, key) -> { courseId, contractDraft }`：创建 course 壳和独立 Contract draft，不创建 SyllabusDraft。
- `getContract(courseId) -> ContractDraftDTO | ApprovedContractDTO`。
- `reviseContract(courseId, feedback, expectedDraftRevision, key)`：自然语言修改 Contract draft，生成新的 draftRevision。
- `approveContract(courseId, expectedDraftRevision, key) -> { contractRevisionId }`：原子写 immutable revision + current pointer。
- `generateOutline(courseId, contractRevisionId, key)`：只接受已批准 Contract，创建 SyllabusDraft 并把 `contractRevisionId` 写入。

- [ ] **Step 1: 写失败 API 测试。**

断言：新的 Contract 路由只保存 Contract draft；重启后 GET Contract 可读；未 approve 时正式 generate outline 返回 `CONTRACT_NOT_APPROVED`；approve 后无大纲状态仍可恢复；同 key 重放不重复生成；同 key 异 body 返回既有幂等错误。另加旧兼容 shim 的测试：POST `/api/authoring/syllabus/generate` 接受 `userBrief`，返回原有 draft 形状并同时落 Contract Draft/provisional SyllabusDraft，但不写 ApprovedContract、不激活、不生成 VersionSnapshot。

- [ ] **Step 2: 运行测试确认失败。**

Run: `pnpm test -- tests/syllabus/syllabus-service.test.ts tests/syllabus/syllabus-routes.test.ts`

Expected: FAIL because current `generateOutline` bundles Contract and SyllabusDraft in one operation.

- [ ] **Step 3: 实现服务层状态转换。**

生成、修改、批准都在同一课程锁内；Contract approved 写入前不生成正式 Version；`contract-draft → contract-reviewed` 可在没有 SyllabusDraft 的情况下独立存在。批准操作使用 expected draft revision 和 Idempotency-Key。

- [ ] **Step 4: 拆分路由并保留兼容输入。**

保留旧 `userBrief` 字段作为 seed 的兼容别名；新路由使用 `/contract` 语义。旧 shim 允许 provisional SyllabusDraft 以保持 S-A 旧验收，但正式激活和 Version 生成仍必须通过 Contract approve；新客户端必须走显式 Contract review gate。

- [ ] **Step 5: 运行 syllabus 测试和提交。**

Run: `pnpm test -- tests/syllabus && pnpm typecheck`

```powershell
git add apps/learning-studio/src/modules/syllabus apps/learning-studio/src/shared/syllabus-contracts.ts apps/learning-studio/tests/syllabus
git commit -m "feat: add persisted contract approval flow"
```

## Task 4: 大纲绑定 ApprovedContract

**Files:**
- Modify: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-store.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/ai-outline-generator.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/outline-generator.ts`
- Test: `apps/learning-studio/tests/syllabus/outline-generator.test.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-activate.test.ts`

**Interfaces:**
- `SyllabusDraft.contractRevisionId: string`。
- `SyllabusRevisionContent.contractRevisionId: string`。
- `SyllabusManifest.contractRevisionId: string`。
- `OutlineGenerateInput` consumes `approvedContract` instead of letting the outline generator invent teaching policy。

- [ ] **Step 1: 写失败测试。**

覆盖：大纲 Prompt 收到完整 ApprovedContract；Contract revision 不存在或已不是 current 时拒绝；激活包 manifest/content 的 `contractRevisionId` 一致；旧 revision 无该字段时可以读，但不能作为新 Version 生成的 current binding。

- [ ] **Step 2: 运行测试确认失败。**

Run: `pnpm test -- tests/syllabus/outline-generator.test.ts tests/syllabus/syllabus-activate.test.ts`

Expected: FAIL because SyllabusDraft and SyllabusManifest currently have no Contract identity.

- [ ] **Step 3: 实现绑定和生成输入。**

在生成大纲前从 ContractStore 读取 current approved revision；把同一 Contract revision 写入 draft、rev-N content 和 manifest；大纲微调若改变教学策略必须回到 Contract revise/approve，不允许在 syllabus fineTune 中静默替换 Contract。

- [ ] **Step 4: 保持旧数据读取兼容。**

历史 revision 读取时不改写磁盘；缺少 Contract identity 的历史内容只允许展示/读取。新生成流程必须使用新 identity，不能伪造历史 Contract revision。

- [ ] **Step 5: 运行测试并提交。**

Run: `pnpm test -- tests/syllabus tests/web/syllabus-client.test.ts && pnpm typecheck`

```powershell
git add apps/learning-studio/src/modules/syllabus apps/learning-studio/src/shared/syllabus-contracts.ts apps/learning-studio/tests/syllabus
git commit -m "feat: bind syllabi to approved design contracts"
```

## Task 5: VersionSnapshot Contract revision 溯源与一致性

**Files:**
- Modify: `apps/learning-studio/src/shared/version-contracts.ts`
- Modify: `apps/learning-studio/src/modules/generation/version-store.ts`
- Modify: `apps/learning-studio/src/modules/generation/generation-service.ts`
- Modify: `apps/learning-studio/src/modules/generation/quality-gate.ts`
- Test: `apps/learning-studio/tests/generation/version-store.test.ts`
- Test: `apps/learning-studio/tests/generation/generation-service.test.ts`
- Test: `apps/learning-studio/tests/acceptance/slice-sb.test.ts`

**Interfaces:**
- `VersionSnapshotMetadata.contractRevisionId: string`。
- `WriteSnapshotInput.contractRevisionId: string`。
- `VersionGenerationContext.learningDesign` 和 `contractRevisionId` 来自同一份 current SyllabusRevision。

- [ ] **Step 1: 写失败测试。**

覆盖：manifest 保存 contractRevisionId；读取 manifest/content 成功时 identity 一致；Contract revision 与当前 SyllabusRevision 不一致时质量门/提交失败；重启恢复只认同一 Contract identity 的快照；旧快照读取仍能 fail-closed 或按兼容规则展示。

- [ ] **Step 2: 运行测试确认失败。**

Run: `pnpm test -- tests/generation/version-store.test.ts tests/generation/generation-service.test.ts tests/acceptance/slice-sb.test.ts`

Expected: FAIL because VersionSnapshot metadata has no Contract revision identity.

- [ ] **Step 3: 写入和校验 Contract identity。**

GenerationService 从已激活 SyllabusRevision 读取 `contractRevisionId`，传入 VersionStore；VersionStore 在临时包读回、原子 rename、readSnapshot 和 startup reconciliation 中校验该字段。

- [ ] **Step 4: 保持质量门的学科无关性。**

Contract consistency 只检查结构和 identity；不增加 CFA/JLPT/Python 词表。旧 teaching norms 的负载规则继续通过归一化保留。

- [ ] **Step 5: 运行 generation 测试、typecheck、build 并提交。**

Run: `pnpm test -- tests/generation tests/acceptance/slice-sb.test.ts && pnpm typecheck && pnpm build`

```powershell
git add apps/learning-studio/src/shared/version-contracts.ts apps/learning-studio/src/modules/generation apps/learning-studio/tests/generation apps/learning-studio/tests/acceptance/slice-sb.test.ts
git commit -m "feat: trace version snapshots to contract revisions"
```

## Task 6: 无前置问卷的 Web 流程与跨学科验收

**Files:**
- Modify: `apps/learning-studio/src/web/api/syllabus-client.ts`
- Modify: `apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx`
- Create: `apps/learning-studio/src/web/pages/CourseContractPage.tsx`
- Modify: `apps/learning-studio/src/App.tsx`
- Modify: `apps/learning-studio/tests/web/syllabus-client.test.ts`
- Modify: `apps/learning-studio/tests/web/nl-syllabus-create.test.tsx`
- Create: `apps/learning-studio/tests/web/course-contract-page.test.tsx`
- Create: `apps/learning-studio/tests/acceptance/autonomous-course-design.test.ts`
- Modify: `apps/learning-studio/README.md`

- [ ] **Step 1: 写失败 UI/验收测试。**

断言创建页只有一个自然语言输入；提交后进入 Contract 摘要页；摘要页显示推断主线、假设、未解决项；接受后才能进入大纲生成；自然语言修改只更新 Contract draft，不要求结构化字段；generic/exam-prep/language/programming fixtures 不继承未声明 block/load 规则。

- [ ] **Step 2: 运行测试确认失败。**

Run: `pnpm test -- tests/web/nl-syllabus-create.test.tsx tests/web/course-contract-page.test.tsx tests/acceptance/autonomous-course-design.test.ts`

Expected: FAIL because the current page submits directly to outline generation and no Contract review page exists.

- [ ] **Step 3: 实现客户端接口和 Contract 摘要页。**

页面只呈现可读摘要，不暴露原始 Contract JSON；错误状态区分 `AI_UNAVAILABLE`、Contract schema failure 和待用户确认项；确认/修改操作使用稳定 Idempotency-Key。

- [ ] **Step 4: 更新创建页和路由。**

按钮文案从“生成大纲”改为“创建课程设计”；用户提交后导航到 Contract 页面；Contract 接受后调用 outline generate，再进入现有 SyllabusCoursePage。

- [ ] **Step 5: 运行 Web 和 acceptance 测试并更新 README。**

Run: `pnpm test -- tests/web tests/acceptance/autonomous-course-design.test.ts && pnpm typecheck`

README 说明：最小输入、Contract review pause、未确认 Contract 不生成正式 Version、旧 `userBrief` 兼容和真实 provider 失败语义。

- [ ] **Step 6: Commit。**

```powershell
git add apps/learning-studio/src/web apps/learning-studio/src/App.tsx apps/learning-studio/tests/web apps/learning-studio/tests/acceptance/autonomous-course-design.test.ts apps/learning-studio/README.md
git commit -m "feat: add contract-first course creation flow"
```

## Task 7: 全量回归、Progress 收口与验收报告

**Files:**
- Modify: `docs/superpowers/progress/2026-09-21-autonomous-course-design-progress.md`
- Modify: `docs/superpowers/specs/2026-09-21-autonomous-course-design-design.md`
- Modify: `apps/learning-studio/README.md`

- [ ] **Step 1: 运行完整验证。**

```powershell
pnpm test
pnpm typecheck
pnpm build
```

Expected: all commands exit 0; existing S-A/S-B acceptance remains green; current legacy data is unchanged.

- [ ] **Step 2: 检查关键文件和运行时布局。**

确认以下不变量：

```text
contract/draft.json 可独立恢复
contract/current.json 只指向完整 approved revision
syllabus rev-N 记录 contractRevisionId
version manifest 记录相同 contractRevisionId
未批准 Contract 不存在正式 Version 快照
```

- [ ] **Step 3: 更新 Progress 和设计状态。**

Progress 将 Task 1–7 标为 `done`，记录每个 commit、验证命令和剩余风险；spec 增加实现完成引用，但不把运行时进度写入课程数据。

- [ ] **Step 4: 提交最终收口。**

```powershell
git add docs/superpowers/progress/2026-09-21-autonomous-course-design-progress.md docs/superpowers/specs/2026-09-21-autonomous-course-design-design.md apps/learning-studio/README.md
git commit -m "docs: close autonomous course design rollout"
```

## Verification Gates

1. **Minimal input gate:** 只有 seed 也能创建 Contract Draft，不出现前置问卷。
2. **Persistence gate:** Contract Draft、ApprovedContract 和 SyllabusDraft 可分别存在并在重启后恢复。
3. **Approval gate:** 未批准 Contract 不生成正式 Version；批准后无大纲状态可继续恢复。
4. **Consistency gate:** Intent/Contract mode 差异只产生 unresolved；Contract 内部矛盾硬失败。
5. **No-template gate:** 生产逻辑不含学科词表；跨学科夹具阻止未声明内容块和负载规则泄漏。
6. **Traceability gate:** SyllabusRevision、VersionSnapshot 和 GenerationContext 使用同一 `contractRevisionId`。
7. **Compatibility gate:** 旧 userBrief、旧 teaching norms 和历史 revision 可读取，legacy data 不被改写。
8. **Repository gate:** `pnpm test`、`pnpm typecheck`、`pnpm build` 全部通过。

## Execution Handoff

该计划涉及存储、API、生成链、快照身份和前端入口，但每个任务都有独立测试边界。建议按 Native 方式执行：任务依赖同一套 TypeScript interfaces，连续审阅点比跨上下文切换更重要。执行前需选择 `superpowers:executing-plans`，并在 Task 1、Task 3、Task 5、Task 7 停止复核。
