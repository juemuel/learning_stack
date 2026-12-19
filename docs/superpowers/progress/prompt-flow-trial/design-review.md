# 流程试跑独立设计审阅

日期：2026-10-09。审阅源码基线：`1037c652`，工作树 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack`。审阅输入：`docs/superpowers/specs/2026-10-09-prompt-flow-trial-design.md` 初稿与 `ui-design-notes.md`。本轮只读核对源码并写本报告，未改产品、启动服务、外呼、提交或派生代理。

## 结论

**需要一次局部修订后通过：1 项阻断。** 主方案可实施，不需要增加调用数或扩张到完整学习循环。以下非阻断注意项在计划中落实即可。

## 阻断 B1：兼容学习设计步骤遗漏正式来源标签整形

规格 §2 声明 `compat-version` 真实执行 `learning-design → course-outline → version-content`，§4 又要求复用正式解析/整形 helper，但 §4 处理步骤表只有 `contract-materialize-and-gate`，没有旧链学习设计结果的 materialization。

证据：`apps/learning-studio/src/modules/syllabus/ai-learning-design-generator.ts:35` 拒绝外包 `contract` 的结果；`:39` 以 `learningDesignContractSchema` 校验；`:47`–`:50` 将 `grounding.userSources` 替换为 `formatGroundingForPrompt(input.references, snapshot).sourceLabels`。因此不能把 decode 后的模型对象直接传给大纲，否则模型声称的资料来源与实际进入提示词的资料标签可能不一致，也没有复用正式行为。

**最小修订：** 在固定 registry/处理表明确 `learning-design-materialize`：复用/抽取上述 schema、外层约束和实际资料标签回填为纯 helper，正式适配器与 flow 同用；完整保留 raw 与解码前后真实产物、input/output/hash；不得让 safeOps 覆写来源回填，0 新增模型调用。增加带真实 references、模型返回不同 userSources 的夹具，断言下游 outline 收到正式回填后的契约。无需改变默认 adaptive 链。

## 已满足项

- **固定预算与正式编译：PASS。** 主链 5/条件 6、legacy 3、各中途剩余调用预算明确；直接单次 gateway、固定编译器及正式 `needsAssessmentReview` 复用避免嵌套 generator 额外调用。
- **冻结与配置实际生效：PASS。** PromptBundle 与 FlowTransferBundle 同时冻结并纳入 execution hash；typed source/pointer/target 白名单、固定操作集合与受保护输入不可覆盖。修改映射需真实改变下游 request，并有同解释器 processing preview。
- **试跑契约采用与作用域：PASS。** 明确采用不等于正式 approve；Contract gate 阻断 unresolved；一个选中版本/一个选中 Activity，后槽只在明确 independent-seed 下孤立生成，不编造学员证据或已完成状态。
- **中途输入：设计要求 PASS。** 每个入口完整生产输入，editor/assessment 保留完整 originalRequest，缺上下文不能以隐藏样本补全，example 与 custom 同门。正式 validator 增补计划身份及依赖自洽已列入要求。
- **可修草稿与最终门：PASS。** 非空 JSON 草稿可带缺字段/坏题进入 editor；非法 JSON/null/数组/空对象阻断。final 必须经过既有 normalize、守恒及 `validateActivity`，且 semantic=not-run，不能把局部成功包装为教学质量验收。
- **耐久执行：PASS。** 完整 snapshot/ledger 后发布预约；单实例 writer；同 key 同体复用、异体冲突；持久 callStarted 在外呼前；raw 原文先落盘；重启 interrupted 且无自动外呼/续跑；损坏 fail-closed；未知 POST 只允许显式同 key 原体确认。
- **真实轨迹及动画：PASS。** 配置节点、执行 step、静态 edge 身份分开，activeStep/activeEdge 由后台状态给出；输入输出详情真实可查，seeded/skipped 不冒充 AI 成功；断线停动画，刷新只 GET。
- **独立试跑隔离：PASS。** 旧 DTO/API 与调用数保持，flow/旧 trial 状态及 poller 分离；正式课程/session/answers/progress 不写。

## 计划应明确的非阻断细节

1. **可修草稿呈现。** `draft-diagnostics` 的步骤完成是“已完成检查”，其 payload 仍可 `ok:false`；UI 应显示“发现问题，交编辑器修复”的 warning/issue，不把草稿显示为合格教材。accepted profile 不追加正式不存在的 diagnostics prompt 字段。
2. **起点交叉字段测试。** 对 draft/editor/assessment 的 frozen context 校验 `identity.blueprintId` 与 blueprint、plan.identity、slot 必须等于 plan 中选中 slot、slot/order/dependsOn、learningDesign 与 teachingNorms 内嵌契约的一致性，并运行可用的正式 plan gate。现有 `prompt-custom-context.ts` 主要为 shape validator，不能把它单独当完整 flow 输入门；也不能擅自重写 originalRequest 来“修复”。
3. **显式摘要来源字段。** 计划锁定从 contract/legacy 起点提供 `previousSummaries`/`history` 的 flow seed 容器或有限 DTO 扩展；现有 `ContractGenerateInput` 本身没有这些字段。registry 中出现的 editable source 必须有明确输入路径；未提供的可选 seed 应明确为空，不假造存在的来源。
4. **edge/详情契约。** §4 已要求 fromStepId/toStepId，§6 接口示例未展开，后端锁 DTO 时补在 transition/event 或 run 对应字段中，并给出快速处理步骤仍可在轨道回看的事件关系。UI 布局可以折叠中间步骤，但每个可配置/可检查处理必须能被选中查看。
5. **软件验收证据范围。** 最后“一次原创 seed 真实 flow 原文”可用隔离录制 gateway 执行真实服务/HTTP/处理链并保留原文，不必新建付费 AI 教学质量样本。浏览器必须点明确运行按钮才发外呼；软件通过不替代既有内容质量结论。

## 复核入口

B1 修订落盘后仅复核该差异；随后在同会话独立审实现计划。以上是设计判断，不是产品实现或测试已通过的声明。
