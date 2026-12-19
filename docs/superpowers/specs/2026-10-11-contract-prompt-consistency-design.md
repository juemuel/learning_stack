# 课程设计提示词一致性修复

## 真实故障与目标

用户输入：`我想从零学习期货知识，请循序渐进的教导我`。
真实运行 flow-e722f769-11ff-4e1e-8603-5b3f73225f59 在课程设计校验失败：time_availability 为 low，而同名 unresolved 仅 informational；evidence.rulePath 写成 intent.subject。

本轮目标是修正可编辑课程设计提示词，并以相同原句真实验证。原失败记录、质量门和已接受基线保留。此前用户已授权自主推进及子代理审阅。

## 实施范围

仅修改当前工作草稿的 course-contract.system.guidance，其他提示词、schema、provider、模型、生产激活状态均保持原值。

1. 明确证据路径相对于 contract 本身，列出全部合法顶层字段；允许合法且实际存在的嵌套路径。intent.subject 仅是课程理解，不能用作 contract 规则证据，不能猜测替换为能力目标。
2. 明确每个 low 假设必须同 key 暴露为 needs-confirmation 或 blocking；informational 不满足条件。未知时间安排不得伪装为用户已提供的事实。提供普通跨学科示例，禁止为过门删除假设或提升 confidence。
3. 输出前逐项检查，不要求用户补复杂 JSON，不增加成功路径 AI 调用。

## 验证与限制

先重放原始实际响应，确认两类错误仍被准确拒绝；验证修订后的请求确实含新规则且只改变目标 guidance。通过现有工作台试跑 API 冻结修订配置，以完全相同 seed 开始新流程，留存请求、响应、适配与 gate 结果。失败时据实际产物定位，不伪造通过。

提示词无法保证模型百分之百遵循，单次成功不等于稳定性或教学质量通过。自动有界修订另需 attempt 记录、GET/UI 和预算设计，本轮不加入隐藏重试。
