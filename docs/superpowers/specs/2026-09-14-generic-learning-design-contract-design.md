# Generic Learning Design Contract 设计规范

日期：2026-09-14  
状态：设计审批通过（2026-09-14）

> 审批裁定摘要：① 两阶段生成的额外一次 AI 请求延迟**接受**（初次生成按两次请求计量、共享限流预算）；
> ② LearningDesignContract **仅作为生成诊断信息随大纲保存**（随 teachingNorms.learningDesign 留存），
> 第一版不新增展示 UI；③ LearningDesignReviewer 第一版**仅实现接口 seam**，服务缺省 null 并以
> reviewMode="deterministic-only" 显式可观测。实施条件（Global Constraints 摘要）：服务零学科分支与
> 学科词表；参考资料只来自请求输入且有界分隔；确定性质量门优先、语义审查仅 seam；历史文件读取归一化
> 且绝不改写。实施计划与验证：见 plans/2026-09-14-generic-learning-design-contract-plan.md（Task 1–7 全部完成）。  
范围：Learning Studio 的自然语言课程大纲生成与 Version 内容生成

## 1. 背景与问题

当前生成链路把通用课程教学假设直接写进系统提示词：

- 大纲生成器默认要求「新词汇 / 语法点」；
- Version 生成器默认要求「代码块 / 小实验」；
- `TeachingNorms` 用语言学习字段表达所有学科的教学负载；
- 质量门只验证 JSON 结构、引用闭合和少量关键词，不判断课程设计是否适合用户目标。

这会导致 CFA Level II 这样的课程得到一个结构合法、但教学层级错误的结果。问题不是缺少 CFA 专用配置，而是通用服务没有先理解「这是什么课程、学习者要获得什么能力、什么题型适合验证能力」。

本规范将课程特有的教学设计放入 AI 生成的中间契约，而不是放入服务代码。服务只负责通用的生成编排、Schema 校验、契约一致性检查和失败恢复。

## 2. 目标

1. 同一套服务支持语言、编程、考试备考、理论知识和实践技能等不同课程。
2. 服务不包含 CFA、JLPT、Python 等课程的硬编码知识地图或专用分支。
3. 生成前先得到结构化的 `LearningDesignContract`，后续大纲与 Version 生成都消费同一份契约。
4. 教学内容、学习目标、活动形态和题型之间具有可校验的一致关系。
5. 去除与学科无关的「词汇、语法、代码块、小实验」全局默认规则。
6. 保持现有 Course → SyllabusRevision → VersionBlueprint → GeneratedVersionSnapshot 领域层级不变。
7. 已存在的大纲草稿、已激活大纲和 legacy 课程可以读取；迁移不要求重写历史课程内容。

## 3. 非目标

- 不在服务代码中内置任何具体考试的 Topic Outline、权重或年份内容。
- 不让 AI 自动宣称课程覆盖了某个官方考试的全部考点；准确性依赖用户提供的目标和可选参考资料。
- 不在本次变更中重做学习页面的布局系统。
- 不把人工课程编辑器重新设为生成必经步骤。

## 4. 核心原则

### 4.1 三层职责

```text
用户目标 / 可选参考资料
        ↓
LearningDesignContract（AI 推导的学习设计契约）
        ↓
SyllabusDraft / VersionSnapshot（AI 生成的课程与内容）
        ↓
通用 Schema + Contract Quality Gate + 可选语义审查
```

Prompt 负责推导和合成，Schema 负责表达边界，质量门负责验证结果是否自洽。任何一层都不能假设某个固定学科。

### 4.2 「如何教」与「教什么」分离

`LearningDesignContract` 描述能力目标、递进关系、学习单位、评估方式和内容选择规则；`VersionBlueprint` 描述这一版本的主题范围。Contract 不替代 Blueprint，也不携带具体教材正文。

### 4.3 学科特征由模型推导

系统可以要求模型识别课程模式，但不得用固定的 `if course === ...` 分支决定结果。所有课程特有的教学动作必须以结构化字段返回，供后续阶段消费和验证。

## 5. 数据模型

### 5.1 LearningDesignContract

新增共享类型 `LearningDesignContract`：

```ts
export interface LearningDesignContract {
  courseMode: string;
  learnerLevel: string;
  competencyGoal: string;
  competencyVerbs: string[];
  progression: Array<{
    stage: string;
    purpose: string;
    expectedEvidence: string[];
  }>;
  learningUnit: {
    label: string;
    rationale: string;
    expectedScope: string;
  };
  assessment: {
    purpose: string;
    formats: string[];
    relationshipPattern: string;
    feedbackMode: string;
  };
  contentPolicy: {
    requiredSections: string[];
    optionalSections: string[];
    excludedSections: string[];
    loadRules: Array<{
      metric: string;
      target: string;
      maximum: number | null;
      unit: string;
    }>;
  };
  grounding: {
    userSources: string[];
    authorityBoundary: string;
    freshnessRequirement: string;
  };
}
```

字段是开放字符串而不是固定的学科枚举。`courseMode` 只是模型对教学模式的解释标签，不是服务分支条件。`contentPolicy` 中的 `loadRules` 可以表达词汇、代码、公式、案例、题目或其他学科负载；没有对应规则时不得自动生成该类内容。

### 5.2 TeachingNorms 调整

`TeachingNorms` 增加必填字段 `learningDesign`，并将现有语言专用的 `perInteractionLoad` 降为兼容输入，不再作为质量门的全局规则。新的通用字段如下：

```ts
interface TeachingNorms {
  languageStyle: string;
  learningDesign: LearningDesignContract;
  interactionRules: string[];
  requiredContentSections: string[];
}
```

`requiredContentSections` 和 `interactionRules` 仍然保留，作为易读的生成指令；它们必须由 `learningDesign` 推导，不得和 Contract 互相矛盾。

历史数据读取时，服务将旧的 `perInteractionLoad` 转换成 `contentPolicy.loadRules`，但不会把旧的词汇/语法规则复制成新课程的默认规则。

### 5.3 OutlineDraft

`OutlineDraft` 继续保留 `title`、`description`、`teachingNorms` 和 `versionBlueprints`。不新增 CFA 等学科专用字段。`teachingNorms.learningDesign` 是大纲草案的一部分，用户微调大纲时随完整大纲一起重新生成。

## 6. 生成流程

### 6.1 初次生成

初次生成分为两个 AI 阶段：

1. `LearningDesignGenerator` 根据 `userBrief` 和可选参考资料推导 `LearningDesignContract`。
2. `AiOutlineGenerator` 接收完整 `userBrief + LearningDesignContract`，生成 `OutlineDraft`。

两阶段都必须输出 JSON，并通过独立 Schema 校验。第二阶段不得自行发明与 Contract 冲突的教学模式。

服务端保存最终大纲草案时只保存第二阶段完整结果；Contract 通过 `teachingNorms.learningDesign` 一起留存，确保后续 Version 生成使用的规则与用户看到的大纲一致。

### 6.2 大纲微调

微调请求将以下内容完整传给模型：

- 原始 user brief；
- 当前完整大纲；
- 当前 `LearningDesignContract`；
- 用户反馈。

模型必须重新返回完整大纲。反馈若改变课程模式、学习层级、评估方式或学习单位，Contract 与 Blueprint 必须同步更新；只改变措辞时不得无故重建课程设计。

### 6.3 Version 生成

`VersionGenerationContext` 增加 `learningDesign` 字段。Version 生成器必须：

- 以 Contract 的 `competencyGoal` 和 `competencyVerbs` 决定教学动作；
- 以 Contract 的 `learningUnit` 决定 Activity 粒度；
- 以 Contract 的 `assessment` 决定题目关系和反馈方式；
- 只使用 `contentPolicy.requiredSections` 或模型判断为必要的 optional section；
- 不得因为系统提示词而自动添加代码、词汇、语法、实验或案例块；
- 让每个 Activity 的 completion rule 能够证明对应的 expected evidence。

通用 Prompt 可以要求「先建立情境、解释概念、提供练习、给出反馈」，但这些不是固定内容块；实际块类型必须由 Contract 与课程内容共同决定。

## 7. Prompt 设计

### 7.1 通用系统提示词

通用 Prompt 只规定：

- 输出 JSON 和字段完整性；
- 不能丢失用户明确提出的目标、边界和参考资料；
- 必须先解释课程模式和能力目标，再生成大纲；
- 不得把某一学科的教学模板套用到其他学科；
- 生成内容必须服从 Contract。

通用 Prompt 不再出现「每次一个小代码块」「新词汇 ≤ N」「语法点 ≤ N」等固定规则。

### 7.2 结构化约束

所有 AI 输出均通过 Zod Schema。解析失败、Contract 缺字段、Contract 与大纲不一致、或 Version 内容违反 Contract 时，进入现有受控失败/重试链路，不回退到 Fake 生成器。

## 8. 通用质量门

### 8.1 大纲质量门

新增 `runLearningDesignQualityGate`，只做跨学科检查：

1. `competencyGoal` 非空且至少包含一个可观察能力动词；
2. `progression` 每阶段都有目的和可观察证据；
3. `learningUnit`、`assessment` 和 `contentPolicy` 均非空；
4. `requiredSections` 与 `excludedSections` 不冲突；
5. `interactionRules` 与 Contract 的 assessment/content policy 不矛盾；
6. VersionBlueprint 的目标和范围覆盖课程 Contract，但不重复生成具体教材正文。

这些检查不识别 CFA、JLPT 或其他学科名称。

### 8.2 Version 质量门

现有结构质量门保留，并新增通用契约检查：

1. required section 必须在内容中出现可识别证据；
2. excluded section 对应的 block type 或明显模板文本不得出现；
3. loadRules 仅检查 Contract 明确声明的 metric；未声明的 metric 不作默认限制；
4. Activity 的题目和 completion rule 必须与 assessment.relationshipPattern 一致；
5. summary 必须回顾 Contract 要求的能力证据，而不是只重复 Blueprint 标题。

### 8.3 语义审查 seam

在确定性质量门通过后，生成服务预留 `LearningDesignReviewer` 接口。Reviewer 输入 Contract、Blueprint 和生成快照，输出结构化的 `pass/issues/suggestions`。Reviewer 不能修改内容；失败时服务将有限次把问题反馈给同一生成策略重试。没有配置 Reviewer 时仍可运行确定性质量门，行为必须显式可观测，不得静默假装完成语义审查。

## 9. 兼容性与迁移

- 旧的 `OutlineDraft`、`SyllabusDraft` 和已激活 revision 可以读取。
- 读取旧教学规范时，生成归一化的 `LearningDesignContract`；不修改历史文件，直到用户再次编辑或重新生成。
- 现有 `FakeOutlineGenerator` 和 `FakeVersionGenerator` 继续只服务测试/显式开发模式，但测试夹具需要补齐新的 Contract。
- `data/cfa/level-1` 等 legacy 内容保持只读，不迁移成新的专用配置。
- 未配置真实 AI provider 时仍按现有策略返回受控错误，不自动回退到通用 Fake 内容。

## 10. 文件与接口影响范围

预计修改范围：

- `src/shared/syllabus-contracts.ts`：新增 Contract 类型并调整 TeachingNorms；
- `src/modules/syllabus/syllabus-schema.ts`：新增 Contract Schema 与兼容归一化入口；
- `src/modules/syllabus/ai-outline-generator.ts`：拆分设计推导与大纲生成 Prompt，移除学科错误默认规则；
- `src/modules/syllabus/outline-generator.ts`：扩展生成器接口和 Fake fixture；
- `src/modules/generation/version-generator.ts`：把 Contract 注入 VersionGenerationContext；
- `src/modules/generation/oneshot-version-generator.ts`：改为消费 Contract，不再硬编码代码/语言课程规则；
- `src/modules/generation/quality-gate.ts`：增加通用 Contract 质量检查；
- `tests/syllabus/*`、`tests/generation/*`：新增跨学科夹具、兼容旧数据、模板污染和契约一致性测试。

不修改：Course/Version 持久化身份、学习会话协议、快照目录结构和前端学习页路由。

## 11. 验收标准

1. 使用同一真实生成服务，输入语言学习目标时可以生成词汇/语法规则；输入编程目标时可以生成代码/实验规则；输入考试分析目标时可以生成题组/案例规则；三者不共享错误模板。
2. 输入「系统复习 CFA Level II」时，服务不会因为通用模板自动生成语言或代码教学结构；其学习模式、能力动词、评估方式和学习单位来自模型推导与用户提供的参考材料。
3. 修改 CFA 专业内容不需要改动 TypeScript 服务代码或添加 CFA 分支。
4. 任意学科的 Contract 缺少必需结构、与大纲冲突或 Version 内容违反 Contract 时，质量门失败并给出可定位的结构化问题。
5. 旧课程大纲读取和既有测试保持兼容；无 AI provider 时不产生伪造的正式课程内容。
6. 生成链路可记录每次生成使用的 Contract，便于解释「模型为什么选择这种教学方式」。

## 12. 待评审事项

本规范需要用户确认以下决策后再进入实施计划：

- 两阶段生成是否接受额外一次 AI 请求延迟；
- `LearningDesignContract` 是否作为用户可见的大纲详情的一部分展示，还是仅作为生成诊断信息保存；
- `LearningDesignReviewer` 在第一版是否接入真实 AI，还是先实现接口和确定性质量门。

