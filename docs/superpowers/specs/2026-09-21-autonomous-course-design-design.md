# Autonomous Course Design 设计规范

日期：2026-09-21  
状态：实现完成（2026-09-21，Task 1–7；进度与提交见 [progress](../progress/2026-09-21-autonomous-course-design-progress.md)）
范围：Learning Studio 的课程初始化、教学设计契约生成与大纲生成入口

## 1. 背景

当前 B-1 已经实现了：AI 先生成 `LearningDesignContract`，再生成大纲，Version 继续消费同一份 Contract，并通过确定性质量门校验。这个方向解决了“所有学科套用语言/编程模板”的问题，但入口仍把 `userBrief` 当作课程设计的主要输入。

旧的 CFA Prompt 表明，课程质量还依赖大量“如何教”的规则：前置知识边界、能力导向、学科教学法、互动节奏、掌握判定与复习方式。它们不应要求课程创建者逐项填写，也不应继续以旧聊天代理指令的形式存在。

本规范把课程创建改成 AI 主导的初始化流程：用户只需提供课程主题或一句自然语言意图；AI 自动推导课程设计规则、大纲和不确定性；用户只在结果生成后确认或用自然语言修改。

## 2. 目标

1. 课程创建者不填写教学设计表，不预先配置学习重点、版本结构、题型或复习规则。
2. 用户最小输入为课程主题；目标、学习者层级、教学顺序和领域规则由 AI 推导。
3. 可选资料只作为 grounding 输入，不成为必填前置条件。
4. 旧 Prompt 中与教学质量有关的内容被吸收为结构化 Contract 规则。
5. 旧聊天代理、文件操作和 `/course` 指令内容不进入 Contract。
6. Contract 生成后，系统展示可读摘要和默认假设，用户可接受或自然语言修改。
7. 大纲与 Version 必须消费同一份已确认的 Contract。
8. 所有推断、来源和未核验事实可被追溯。
9. 保留现有 Course → SyllabusRevision → VersionBlueprint → VersionSnapshot 领域层级。

## 3. 非目标

- 不把旧 CFA Prompt 原样放回系统提示词。
- 不要求用户填写课程目标、学习者背景、学习顺序、题型偏好或复习规则。
- 不把文件路径、Markdown/HTML 更新、状态读取和 `/course` 命令协议放进 Contract。
- 不在服务代码中增加 CFA、JLPT、Python 等学科分支。
- 不在本切片实现联网检索、来源评分或真实 AI 语义审核。
- 不重做学习页面和 ReviewSession 的完整实现。

## 4. 旧 Prompt 的边界处理

### 4.1 吸收为课程教学规则

以下内容进入 AI 生成的 `LearningDesignContract`：

- 课程能力目标与学习边界；
- 前置知识和重复内容策略；
- Version 的能力导向；
- 学科特有的教学动作，例如估值交叉验证、伦理反例、逐步计算；
- 互动规则，例如先独立作答再反馈；
- 评估、闭卷复述、掌握和复习规则；
- 版权、原创案例和考试范围核验约束。

### 4.2 由应用系统负责

以下内容不进入 Contract：

- “你现在是 learning_stack 项目中的 AI 课程教练”；
- Mode、Course、Version 的声明格式；
- 读取课程目录、进度页和历史文件；
- `/course` 指令协议；
- Markdown、HTML、`course-state.json` 的写入；
- 课程初始化、路由、API、幂等、恢复和文件存储。

这些能力分别属于系统角色、运行时上下文、HTTP API、持久化层和前端状态层。

## 5. 用户入口

### 5.1 最小输入

课程创建入口只要求一个自然语言字段 `seed`：

```text
创建一门 CFA Level II 渐进式学习课程。
```

也允许更丰富但仍然非结构化的输入：

```text
我想系统学习 CFA Level II，重点是估值建模、案例分析和闭卷复述，避免重复 Level I 基础。
```

`references`、附件和已有大纲全部为可选输入。没有资料时，AI 可以先生成课程设计，但必须对未核验事实标记不确定性。

### 5.2 不设置前置问卷

首次创建不能要求用户填写以下字段：

- learner level；
- learning goals；
- learning order；
- required sections；
- assessment formats；
- mastery rules；
- review policy；
- domain teaching rules。

这些字段由 AI 推导，用户只在生成结果后修正。

### 5.3 必要澄清

只有在缺失信息会导致课程身份无法确定时才允许追问，例如输入“帮我做一门金融课”时询问具体主题。追问最多一次一组，优先生成一个带假设的草案，而不是先阻塞用户。

## 6. 核心对象与状态

### 6.1 CourseSeed

`CourseSeed` 是用户原始意图，不是课程设计表：

```ts
interface CourseSeed {
  seed: string;
  references?: UserReference[];
  source: "user";
}
```

系统可以在请求边界规范化文本和有界参考资料，但不得把缺失的教学字段变成必填校验。

### 6.2 CourseIntent

`CourseIntent` 是 AI 从 Seed 推导出的中间理解，不直接作为课程权威数据：

```ts
interface CourseIntent {
  subject: string;
  inferredGoals: string[];
  inferredLearnerBoundary: string[];
  inferredDomainMode: string;
  unresolved: string[];
  assumptions: Assumption[];
}
```

### 6.3 LearningDesignContractDraft

Contract Draft 是 AI 生成的课程教学设计，扩展现有 B-1 的 `LearningDesignContract`：

```ts
interface LearningDesignContractDraft {
  contract: LearningDesignContract;
  assumptions: Assumption[];
  evidence: ContractEvidence[];
  unresolved: UnresolvedItem[];
  diagnostics: {
    inferenceMode: "ai-inferred";
    reviewerMode: "deterministic-only";
  };
}

interface Assumption {
  key: string;
  value: string;
  source: "ai-inferred" | "project-default" | "user-reference" | "legacy-data";
  confidence: "high" | "medium" | "low";
  userCorrectionImpact: "local" | "contract-wide" | "syllabus-wide";
}

interface ContractEvidence {
  rulePath: string;
  source: "seed" | "reference" | "legacy-data" | "ai-inferred";
  note: string;
}

interface UnresolvedItem {
  key: string;
  reason: string;
  severity: "informational" | "needs-confirmation" | "blocking";
}
```

`LearningDesignContract` 本体继续描述能力、学习单位、递进、教学、评估、内容、掌握和 grounding 规则；新增元数据只用于追踪推断，不把模型猜测伪装成用户输入或官方事实。

Contract 本体明确包含两个可选学科化但通用的策略对象，第一版也要求 AI 输出并通过质量门：

```ts
interface LearningDesignContract {
  // existing B-1 fields...
  interactionPolicy: {
    pacing: string;
    attemptBeforeFeedback: boolean;
    progressionRule: string;
  };
  masteryPolicy: {
    completionEvidence: string[];
    masteryEvidence: string[];
    reviewTrigger: string;
    promotionRule: string;
  };
}
```

旧 `TeachingNorms` 或 legacy revision 缺少这两个字段时，读取边界合成通用默认值：

- `interactionPolicy.attemptBeforeFeedback = false`，`pacing = "stepwise"`，`progressionRule = "complete-current-activity-before-next"`；
- `masteryPolicy.completionEvidence = ["activity-completion"]`，`masteryEvidence = ["explicit-review"]`，`reviewTrigger = "incorrect-or-low-confidence"`，`promotionRule = "completion-does-not-imply-mastery"`。

这些默认值只用于兼容旧数据，不会被当作新课程的学科教学设计来源；新课程必须由 Contract Generator 显式返回策略对象。

### 6.4 Contract 生命周期

```text
seeded → interpreting → contract-draft → contract-reviewed
       → syllabus-draft → syllabus-reviewed → active
```

Contract Draft 未确认时，不得生成正式 Version 快照。大纲可以先作为草案生成，正式激活仍需绑定已确认 Contract。

## 7. 生成流程

```text
CourseSeed
  ↓
CourseIntent inference
  ↓
LearningDesignContractDraft
  ↓
deterministic contract gate
  ↓
readable summary + assumptions
  ↓
user accept / natural-language correction
  ↓
ApprovedContract
  ↓
SyllabusDraft
  ↓
Syllabus quality gate
  ↓
user review / activate
  ↓
Version generation and learning
```

### 7.1 AI 推导阶段

AI 使用以下输入：

- 用户 Seed；
- 有界用户参考资料（如有）；
- 项目内可读取的 legacy 课程资料（仅在明确的 legacy 适配路径中）；
- 通用学习设计原则。

AI 输出 `CourseIntent` 和 `LearningDesignContractDraft`。如果资料不足，输出假设和未解决项，不要求用户补齐整套课程配置。

### 7.2 Contract 质量门

确定性检查包括：

- 至少一个可观察能力目标和能力动词；
- progression 每阶段都有目的和 evidence；
- learningUnit、assessment、masteryPolicy 非空；
- required/excluded sections 无冲突；
- interaction、assessment、completion 规则相互一致；
- 低置信度事实不会被标记为已核验官方事实；
- 不包含旧聊天运行指令或文件写入动作；
- 不出现学科模板污染。

### 7.3 结果确认阶段

前端显示摘要而不是原始 JSON：

```text
课程：CFA Level II

AI 推导的课程主线：估值建模 + 案例分析 + 闭卷复述
默认学习边界：不重复 Level I 基础
版本组织：每个版本围绕一项可验证能力
掌握判定：完成教学后还需闭卷复述和新案例应用

待核验：2026 年官方权重和考试范围

[接受课程设计] [用自然语言修改]
```

用户修改使用自然语言，例如“把固定收益提前”“增加伦理案例”“不要默认掌握 Level I”。系统将修改重新送入 Contract 生成阶段，并保留新的 Contract revision。

### 7.4 大纲生成阶段

大纲生成只消费：

- CourseSeed；
- ApprovedContract；
- bounded references；
- 已有大纲（仅微调时）。

大纲不得重新发明 Contract 中的教学规则。若反馈影响教学模式、学习层级、评估方式或学习单位，必须同步产生新的 Contract Draft；若只是措辞调整，可以保持 Contract revision 不变。

### 7.5 Version 生成阶段

Version 继续使用现有 S-B 生成链，但上下文必须绑定当前 ApprovedContract。Contract 决定：

- Activity 粒度；
- 内容块选择；
- 题型和反馈关系；
- completion evidence；
- 可复用的复习素材。

系统仍不允许已生成快照被静默覆盖。

## 8. 错误与不确定性

- 无法识别课程主题：允许一次澄清；不创建正式 Contract。
- Contract JSON 无法解析：受控失败，不生成大纲。
- Contract 结构合法但低置信度：允许生成草案，但显示 unresolved 项。
- 官方年份/权重未核验：标记 `needs-confirmation`，不得写入硬性覆盖结论。
- Contract 与大纲冲突：质量门失败，要求重新生成，不静默修补。
- 用户修改影响全局教学规则：创建新 Contract revision，不原地修改已激活 Contract。
- 真实 provider 不可用：保持现有 `AI_UNAVAILABLE`，不自动回退正式 Fake 内容。

## 9. 兼容与迁移

- 保留现有 B-1 两阶段 Contract → Outline 链路。
- `userBrief` 向后兼容，内部归一化为 `CourseSeed.seed`。
- 旧 `TeachingNorms` 继续在读取边界转换为 Contract。
- 现有 S-A/S-B API 不要求用户新增字段。
- 第一版可以不提供完整 Contract 编辑器，只需摘要确认和自然语言修改入口。
- 旧 CFA Prompt 不作为默认系统 Prompt；其中教学规则应转成 Contract 生成器的通用提示约束和测试夹具。

## 10. 推进方式：Design → Plan → Progress → Step

### Design

本文件定义领域边界、对象、状态和验收口径。用户审阅并批准后，才进入实施计划。

### Plan

实施计划按独立任务拆分，每个任务包含：目标、输入输出、失败测试、实现、验证和提交边界。第一版建议拆为：

1. CourseSeed/Intent 类型与 Contract Draft 元数据；
2. AI 推导 Prompt 与确定性 Contract Gate；
3. 摘要确认与自然语言修改 API；
4. Syllabus 生成绑定 ApprovedContract；
5. S-B/Version 生成绑定 Contract revision；
6. CFA Level I/II 与 generic course 验收夹具；
7. README、迁移说明和最终回归。

### Progress

维护一个短状态记录，按任务标记：`not-started`、`in-progress`、`blocked`、`done`。每个任务记录 commit、测试命令和未决风险。Progress 不写入运行时课程数据。

### Step

每次只执行一个 Step：

1. 先写失败测试；
2. 运行并确认失败原因正确；
3. 写最小实现；
4. 运行聚焦测试、typecheck、必要构建；
5. 更新 Progress；
6. 提交并停在检查点。

用户在 Contract 持久化、Contract/大纲 API、Version identity 绑定和最终回归处拥有审阅暂停点；摘要确认发生在 Contract API 阶段内部，不另设独立实现批次。

## 11. 验收标准

1. 用户只输入“创建一门 CFA Level II 课程”即可得到 Contract Draft 和大纲草案，不出现前置问卷。
2. 用户不提供重点、学习顺序、题型或复习规则时，AI 仍能生成这些内容，并标记推断来源。
3. 用户可以在结果页用一句话修改全局教学策略，系统生成新的 Contract revision。
4. CFA 课程不自动继承语言或编程模板；通用课程仍能生成适合自身主题的教学规则。
5. 未确认 Contract 不产生正式 Version 快照。
6. 大纲和 Version 使用同一 ApprovedContract，且质量门能发现冲突。
7. 旧课程和旧 API 输入保持可读兼容。
8. `pnpm test`、`pnpm typecheck`、`pnpm build` 通过。

## 12. 明确决策

- 用户最小输入：一个自然语言课程主题/意图；其他字段全部可选。
- AI 负责推导课程重点、学习顺序、教学方法、评估和掌握规则。
- 用户确认发生在 AI 生成 Contract Draft 之后，不在生成前填写课程设计。
- Contract 作为生成权威；大纲和 Version 不得各自重新设计教学规则。
- 旧 Prompt 仅贡献课程教学规则样例，不贡献旧聊天代理、文件操作和指令协议。
- 第一版使用确定性质量门，不接入真实语义 Reviewer。

### 13.5 旧 `userBrief` 端点兼容裁定

现有 `POST /api/authoring/syllabus/generate` 保留为兼容 shim。它接受旧 `userBrief`，生成并持久化 Contract Draft，同时可以生成 provisional `SyllabusDraft` 以保持旧 S-A 验收和旧客户端可读；它不得创建 ApprovedContract、激活 SyllabusRevision 或 VersionSnapshot。新 UI 不依赖该 shim，而是使用显式 Contract 生成 → 审阅/修改 → approve → syllabus generate 路径。这样旧端点保持可用，但任何正式 Version 仍然必须经过 Contract approve。

## 13. Plan 阶段必须回应的裁定

### 13.1 Contract 中间状态的持久化归属

`contract-draft` 和 `contract-reviewed` 是独立于 `SyllabusDraft` 的课程级状态。Plan 必须新增课程级 Contract 存储实体或等价的原子存储边界，使“已确认 Contract、尚无大纲”可以在重启后恢复；不得采用先生成大纲、再回填 Contract 确认的绕过方案。正式 Version 只能引用已确认的 Contract revision。

### 13.2 学科模板污染的确定性判定

Plan 不得引入 CFA/JLPT/Python 学科词表或服务分支。确定性质量门采用两层策略：

1. Contract 内部自洽检查：`courseMode`、`requiredSections`、`excludedSections`、`loadRules`、assessment 和 expected evidence 之间必须一致；
2. 跨学科夹具验收：generic、language、programming、exam-prep Contract 分别验证不会继承其他 Contract 未声明的内容块和负载规则。

夹具是防回归证据，不把具体学科词表变成生产逻辑。

### 13.3 Contract revision 与 Version 快照绑定

Plan 必须为 VersionSnapshot manifest 增加 `contractRevisionId`（或等价的不可变 Contract identity），并在生成提交、读取和完整性校验中保持一致。S-B 生成上下文、Version 快照和当前 ApprovedContract 不匹配时必须失败，不得仅依赖内存对象证明一致性。

### 13.4 CourseIntent 与 Contract mode 的差异

`CourseIntent.inferredDomainMode` 只是 AI 的中间解释标签，`LearningDesignContract.courseMode` 是最终 Contract 标签。两者不要求字面相等；不一致时记录 `unresolved` 诊断，不硬失败、不触发服务分支。只有 Contract 自身的结构和规则不一致才进入质量门失败。
