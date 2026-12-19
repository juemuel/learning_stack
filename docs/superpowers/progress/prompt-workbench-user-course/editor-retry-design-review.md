# 从本次实际编辑输入准备重跑：设计/计划审阅

**Spec PASS；Plan PASS。无实现前阻塞。** 本结论仅允许有界前端实现和验证，不代表尚未实现的恢复入口或修复教材已通过。

已读取 `editor-retry-spec-plan.md`，只读核对现有工作台编辑起点输入验证、executor 初始化/条件复核逻辑及第三轮真实 editor 输入。未修改代码、运行服务或 AI；仅写本报告。

现有 editor 输入确为 `{originalRequest,draft}`。`prompt-flow-input.ts:84`–`:95` 校验原请求形状并从 originalRequest.user 取得实际上下文；`prompt-flow-executor.ts:32`–`:33` 可从该上下文建立原 plan/slot/contract 和 draft，`:47` 再提交实际编辑输入。因此复用本次已执行 editor detail.input、使用现有 custom/activity-editor 起点可沿用真实上游，不需要新增后端协议或让普通用户手写 JSON。

终态 adaptive 流程、真实已执行 editor、无提交/unknown/读取中断的入口限制合理。准备动作仅 GET；成功后只装填设置，需另点现有运行按钮才 POST，保留原 flow 及其失败状态。现有从起点执行与 seeded 前置显示可以诚实表达“沿用输入，后半段新试跑”，不能说从头生成成功。

计划包括实际输入/零POST、错身份/读取错不覆盖、迟到响应、不适用状态和来源提示的 RED，之后受影响回归、typecheck、隔离构建、停写审阅和浏览器从真实失败记录操作，覆盖所需风险。实施时按已有要求落实：

- GET 请求固定原 flowId/stepId；回包检查 flowId、stepId、record.stepId，并确认实际 editor 成员及 input 含 originalRequest/draft。拒绝缺失、错误身份及失效响应，不回退示例。
- 捕获 generation/当前 flow 身份和设置签名；较晚准备请求、切换记录/输入、启动新运行或卸载使旧准备结果失效。失败不部分修改表单。使用现有提交锁，不能在 unknown 时装填另一份输入。
- 保存完整实际 input，不把最新 working 重编译成旧 originalRequest，也不取错误 final output 代替 editor 所收 draft。来源提示应随这份装填输入绑定；手改或换来源后不能仍无条件宣称它等于旧记录。
- 原请求与上游 plan/slot 仍冻结。新 working prompt/transfer 在新的显式 POST 冻结，用于本次实际执行的下游节点；若 assessment 条件成立，其调用也使用新快照，所以通用说明应是“后半段使用当前配置”，不能保证只影响 editor。原前置阶段不会重新调用。
- 准备按钮的来源至少包含原 flow 身份；新修复运行与原运行的关系在页面提示及验收证据中保留，历史 GET 回看不能靠猜测重新建立关联。

第三轮原失败应继续留在 round-3-attempt-1，新尝试单列 round-3-repair。既有两次全链路完成证据和第二轮内容缺陷均不能因后半段修复被覆盖。后半段成功只说明实际执行部分完成，结构 PASS 也不等于教学质量通过。

后续独立源码审阅须核 race、身份、配置冻结和源记录标记；root 负责发布前无活跃生成检查及实际浏览器操作。本次不扩大到后端、自动重试或批量重生成。
