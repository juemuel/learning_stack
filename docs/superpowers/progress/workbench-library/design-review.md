# 工作台记录库 Design 独立审阅

结论：PASS，无设计阻断。已只读核对当前 C 应用的 FlowStore/PromptStore、发布 reservation/provenance 与现有页面边界；未修改产品代码。

设计覆盖用户三项需求：渐进检查题、持久记录与课程往返、画布主要空间；对跨入口完整节点历史的未来范围说明真实，不伪造缺失的执行记录。

计划应明确落实以下实施约束（非新增审批）：

1. 记录列表不能循环调用现有 FlowService.get：当前 FlowStore.read 会加载全部 detail/raw。应新增只读摘要读边界，校验 ledger/snapshot 并裁剪 DTO，不把完整 prompt/request/raw 返回列表。分页/筛选在服务端全记录范围执行，每条损坏隔离；打开详情仍走完整校验。
2. viewingFlowId、running/submitting intent 必须独立；历史选择只切换展示，不取消原运行轮询，也不以所选记录状态放开重复运行。分别测试运行中选择旧记录、结果未知时选择历史、旧 GET 迟到。
3. 发布链接与正式页回链从已校验 reservation/provenance 派生，pending 不承诺已发布；不得信任任意 fromFlow/URL 参数作为真实来源。
4. 检查点规则以当前活动范围和明确 Contract/remainingLoadBudget 为上位约束，只作创作默认，不创建全局题数硬门。旧一题快照与旧 flow 冻结 hash 不改；无须额外 AI 节点。
5. active 与已保存 draft 分别基于自身 revision 更新，保持不可变历史和 schema/requestLayout；要有冲突检查，不覆盖工作台未保存文本，也不整体启用实验 draft。
6. 70% 画布空间是可测验收条件，独立滚动/折叠不能只用 CSS 标称高度；主操作、错误状态和小屏入口应实际可达。

现有 API 可以扩展实现上述边界。设计足够明确，可进入 plan 编写与审阅。
