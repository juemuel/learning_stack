# Task 2 独立前端代码审阅

结论：Spec PASS；Quality PASS（限当前前端范围，最终后端集成尚待审阅）。无已确认阻断项。

审阅了 ActivityTeachingView、TeachingSections、VersionLearningPage、WorkbenchLearningPreviewPage、WorkbenchCourseSourcePicker、candidate client、PromptFlowRunPanel、App 路由及相关测试。未修改产品源码。

独立执行 workbench-learning-preview、workbench-source-input、version-learning-page 三个测试文件，共 17 项通过。

## 已确认

- 预览只调用 candidate GET 和明确确认后的 publish；试答直接使用纯 judgeAnswer，没有正式学习客户端或 session/evidence 写入。传给展示组件的题目经 sanitizeQuestion 处理。
- 共享展示保持锚点题与收尾题的原排序；正式 wrapper 保留服务端提交、幂等 actionKey、刷新和完成处理。
- 发布失败结果未知时，intent ref 保留原 key/body，标题锁定；再次确认沿用原请求，busy ref 阻止并发重复提交。
- flowId/outputHash 作为 candidate 子树 key；加载 effect 有 abort/cancel 和身份校验，切换 flow 不显示旧候选/试答。
- 来源冻结有 generation token、abort、mounted 及课程/版本校验；模式切换卸载 picker，旧请求不能更新来源。StrictMode mount effect 会重新将 mounted 设为 true。
- 独立后段来源不足说明、已生成/待生成标记、派生截断版本及不复制掌握证据文案清楚。

## 非阻断后续建议

1. 新增测试目前只覆盖普通路径；建议补 StrictMode、未完成 freeze 后切换来源模式、乱序 candidate GET 的测试，防回归。
2. 课程预览目前主要显示 outline.description 和版本 learningGoal；可直接展示 contractDraft.contract.competencyGoal 与 learnerLevel，让用户更容易看到课程设计目标。
3. 未确认发布 intent 仅在当前挂载期间保存；刷新或离开路由会丢 key。当前同页错误重试符合计划，但不要宣称刷新后仍能沿用同 key；若后续要求此能力，增加本地待确认凭据恢复。

正式发布恢复、sourceRef 服务端信任、题目 API 脱敏和 provenance 仍须 Task 1/全局审阅验证。本报告不将临时 sourceRef 类型缺口作为前端阻断。

## Task 2 小范围复审

结论：PASS，无新阻断。独立重跑 learning-preview/source-input 两个测试文件，共 10 项通过。

- 课程预览已展示 Contract competencyGoal，客户端 schema 核对相应字段，保留 provenance 所列 hashes/step 信息。
- 待确认发布仅在明确 publish 操作开始时写专用 sessionStorage；GET、试答不写。恢复检查 flowId、outputHash、精确 body 字段、key/title 类型和长度，错误身份不复用。
- 刷新/重新挂载后复用原 key/body，标题锁定；成功或明确 4xx（408 除外）清理凭据。网络/未知失败继续保留，存储不可用时保留同页 ref 的降级路径。
- 新增 StrictMode 成功发布和冻结来源卸载后异步返回测试通过。前述刷新丢 key 的限制已修复。

仍不把有限句式/schema校验视作服务端信任验证，最终依赖后端审阅。
