# 流程试跑设计定点复核

日期：2026-10-09。源码基线 `1037c652`。复核对象：当前 `docs/superpowers/specs/2026-10-09-prompt-flow-trial-design.md`，包括 root 最后修正的 §3 plan gate 调用。

**结论：PASS。当前设计无未关闭阻断，可以进入实施计划审阅。** 这是设计门结论，不代表产品实施、测试或教学质量已通过。

| 项目 | 定点复核结果 |
| --- | --- |
| B1 正式兼容学习设计整形 | PASS。§4 新增 learning-design-materialize，正式/flow 同用纯 helper，拒绝 contract 外包、校验 schema、按冻结 references/snapshot 回填真实 sourceLabels，禁止 safeOps 跳过；保留 raw、解码对象及前后 input/output/hash。§9 有模型错误 userSources 夹具与下游断言，0 额外 call。 |
| C1 可修草稿提示 | PASS。检查步骤 succeeded 与 payload.ok=false 分开，UI 显示修复警示/问题；accepted 不增加正式不存在的 diagnostics 字段。 |
| C2 中途上下文一致性 | PASS。§3 明确 blueprint/identity、plan.identity、所选 slot/order/dependsOn、内嵌 learningDesign 一致；先 versionTeachingPlanSchema 验完整 plan，再 validatePlan(context, {slots: plan.slots, requiredCoverage: plan.requiredCoverage})，与严格生成输出 schema 兼容。原 originalRequest 不重写，前置失败 0 预约/外呼。 |
| C3 显式摘要来源 | PASS。FlowStartInput 增加 seedHistory，固定 registry 来源路径；与 startContext 冲突拒绝，缺省使用明确空源，不伪造来源。 |
| C4 真实 transition | PASS。FlowTransition 有 eventId/seq/edgeId/fromStepId/toStepId/status/at/reason，FlowRun 返回 transitions；快速步骤保留完整轨迹及真实产物，不能浏览器补演。 |
| C5 软件验收范围 | PASS。明确隔离 recording gateway 驱动真实服务/HTTP/helper/gate 完整执行链；本轮不要求真实付费模型样本，浏览器显式按钮触发，软件证据与教学质量分开。 |

初审已通过的固定 5/条件 6 calls、immutable 双配置快照、typed 实际映射、契约采用非批准、oneActivity/独立后槽范围、耐久幂等与 interrupted 不自动续跑、失败停止及独立单节点试跑隔离，在修订中保持。

本轮仅核对规格与源码 helper 签名并写报告；未改产品、启动服务、外呼或 commit。后续按同一设计审实现计划，重点确认每项要求有对应实施位置和有意义的验证。
