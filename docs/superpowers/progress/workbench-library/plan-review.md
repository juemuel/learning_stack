# Workbench Library Plan 独立审阅

结论：PASS，无当前实施阻断。只读核对设计、计划与实际 API。

计划覆盖摘要 API/可信发布往返/提示词默认、前端库与覆盖布局、独立运行身份及真实验收；分页和损坏记录隔离、GET 无 raw/副作用、运行中查看历史和 unknown key 保持均列入测试。70% 目标以两个真实窗口测量，具备验收可操作性。

## 当前 API 可实现性

- FlowStore 摘要新增边界符合当前 read 加载全部产物的实际结构，不需要放松详情校验。
- PromptSaveDraftInput 的 expectedDraftRevisionId、activate 的 expectedDraftRevisionId/expectedActiveRevisionId 可支持列出的 CAS 迁移；当前 live workspace 的 active 与 draft baseProfile 均为 accepted。
- active/draft 基于自身文本独立添加，旧 revision/flow 快照保持原始 hash，题量规则尊重真实契约和整版累计负荷，不新增硬门或 AI 节点。

## 实施时精确注意

1. 若迁移前重新读取发现 active/draft baseProfile 不同，当前 saveDraft 会拒绝跨 profile 写入；不要硬改 readonly profile，应停止该自动覆盖并分析，或使用已有 restore API 加 CAS 切换到已知 revision 后再保存。当前实际状态不构成阻断。
2. cursor 以不可变创建/起始时间与 flowId 为边界；损坏字段的稳定排序/issue 在 DTO 里明确，不能用变化的 finishedAt 造成分页重排。
3. 正式 origin 必须核实 reservation、目标及实际 provenance 的身份/hash，不是只确认 course.json 存在；pending/missing 不能供可信回链。
4. 真实 3–4 题验收应先核实所选契约允许题型、题量和累计预算，选满足条件的活动样本；不能为了验收数字越过更紧契约。

可进入按任务实施及独立代码审阅。
