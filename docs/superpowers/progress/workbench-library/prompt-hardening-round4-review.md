# Prompt hardening round 4 · 独立审阅

结论：**PASS（本轮配置迁移/helper兼容性审阅通过）。** 没有必须修改项。此PASS证明补强规则可通过显式迁移进入编译请求，不证明下一份真实教材会自动正确，也不改变已留存候选的教学FAIL结论。

## 实际审阅范围

实际 C 工作树中的：

- `src/modules/prompts/activity-checkpoint-guidance.ts`
- `tests/prompts/progressive-checkpoints.test.ts`

核对 D `prompt-hardening-round4` 的before/after、changes.diff、manifest、red/green、报告和snapshot-manifest。实际源码SHA256与after记录一致：

- helper：`13DE752475B4BE8AFC234AF61AEE3D5C8D6F139E3FB5A53F81EC4EC468DD9475`
- tests：`1375250B69120DAB8F5992A51ED4F2B666D70CC6F96AFD7C2A416453BA447659`

本轮差异只新增通用`factConsistency`指导段并加入既有marked block，另增加编译请求/冻结快照测试。未修改default JSON、compiler、schema、gate、评分层或布局代码。

## 检查结果

1. **仅三处可编辑guidance**：`activity-draft.system.guidance`、`activity-editor.system.guidance`、`activity-assessment.system.01.guidance`。helper浅拷贝texts并保留其它bundle元数据，只替换既有标记块；不改schema、requestLayout或其它文本key。输入无变更，迁移幂等，原编辑块外内容保留。
2. **器具规则通用且必要**：要求符号约定、初始状态、残留参数清除/重设、模式/单位/频率明确，按实际算法复算输入、显示与解释。没有硬编码CFA金额、利率、设备型号、题目或预设答案。未核实具体设备按键时，可退回可逐步验证的普通算术操作，不强称某型号必出结果。
3. **边界推论正确收口**：不能因只演示一个范围而猜测边界外规律必不同/可能不同；外推需要实际公式、核实事实或反例，否则只说明未演示范围。这与既有充分/必要条件指导相容，不逼迫当前教材扩展到冻结目标之外。
4. **阶段权限保持**：起草/编辑负责正文事实与总结；题目复核仍只在既有题允许字段修正，保留正文、题数、ID、顺序、绑定。末句的“不改变活动正文…”位于题目复核职责子句，不阻止编辑纠正正文。
5. **真实编译路径含规则**：新增测试对accepted/development × draft/editor/assessment共6组合，先显式迁移，再走`createPromptSnapshot`与`compilePromptRequest`；system包含操作与外推约束。现有布局、保护schema、空题型、剩余预算等兼容测试仍通过。
6. **旧冻结记录不被重写**：原flow54的prompt bundleHash与executionHash重算一致，其他历史快照兼容测试通过。helper不是compiler内自动迁移，没有悄悄修改既有冻结prompt或原AI结果。

## 独立验证与限制

作者red.log为6失败/27通过，失败准确落在缺新规则的6请求组合；green.log为33/33通过。

本审阅独立在实际 C app运行：

- `D:/Dev/runtimes/node/current/node.exe node_modules/vitest/vitest.mjs run tests/prompts/progressive-checkpoints.test.ts --reporter=json --outputFile=D:/proj/learning_stack/docs/superpowers/progress/workbench-library/prompt-hardening-round4/review-green.json`：exit0，33/33通过。
- `D:/Dev/runtimes/node/current/node.exe node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit`：exit0，无诊断。

测试与报告只验证指令传递、保留约束和迁移兼容，不把精确字符串测试当作模型教学效果证据。不修改产品、runtime、原产物或活跃配置，不调用AI/浏览器、不发布。后续由root执行正常显式配置迁移、从实际教学编辑输入继续真实采样，并独立审阅新候选；不得手写补教材或把本轮PASS当作发布旧问题样本的许可。
