# Task 2A 独立定向代码门

范围：417d354 → 940e260d4d9c0ffeae96a6edafe07135f1078118。结论 **Yes**，无 Critical / Important；允许按现有计划新目录真实采样。该结论仅为实现符合已批准小设计，不能证明提供方实际执行推理或教材质量通过。

已读实际提交的两个生产文件、三份测试差异及实现报告，并追踪原 request/capture/parse 流程：

- `AIGatewayRequest.providerThinking` 为内部可选 boolean。现 api-key 分支映射 `request.providerThinking ?? false`，未指定和显式 false 保持原值；Bearer 分支保持无提供方扩展字段。
- 只有 `buildActivityEditorRequest` 添加 true，PLAN 与 draft builder 不添加。实际 factory 经模拟 node HTTP 边界的测试断言 false/false/true、恰三请求以及最终返回 editor 的不同内容。
- 完整 JSON.stringify(request) 在外呼前计算阶段 requestHash，flag 在其内；测试独立比较去掉 flag 后的 hash 不同。冻结输入 hash 与请求 hash 的含义没有混同。
- captureRaw 仍先于严格解析；带 think 前缀的最终 content 原样保存后拒绝，恰两 Activity 请求，不返回草稿。网关仍仅接收正常 message.content；reasoning-only 响应为 INVALID_RESPONSE，不取 reasoning 字段补正文。
- max_tokens12000、既有 adaptive 360000 无活动超时、1 PLAN + 2 Activity 调用、规范化边界、不可变发布及 semantic:not-run 均未改。无新公共 schema、真实模型调用或正文手工修复。

测试证据采用作者本提交的 RED→88 聚焦通过、typecheck、三脚本 strict 与 diffcheck 记录；本审阅未重复全套或调用真实 AI。当前工作树读时干净。

Minor / residual：新增测试延续部分紧凑排版，不阻断本改动。提供方能力、思考文本是否混入 content、耗时和真实教材准确性仍未知，交下一轮真实采样与固定七维独立审阅；不能以参数或 hash 代替质量门。perf_store 尚未进入本提交或本代码门。
