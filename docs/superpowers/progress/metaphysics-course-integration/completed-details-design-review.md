# 已完成版本只读详情：独立设计审阅

2026-10-09，symbolic_final_review。结论：**PASS（有界设计）**。

现有 startOrResume 明确拒绝已完成版本；导入历史完成可没有生成快照，因此专设只读详情接口和页面比复用学习启动流程符合现状。三类真实内容来源及 metadata-only 回退合理，保留复习入口，不重学、不改完成记录、不引入 AI 外呼。

实施硬验收条件：

- 完成进度与当前 course/revision/blueprint、default learner 对齐。生成内容必须来自真实已结束会话引用的已学快照；completedAt 有值时核对同次完成，不能按最新快照选择未学内容。
- adaptive completion archive、run、session 与 published refs 完整一致。存在已完成内容事实但快照损坏时失败关闭，不以 legacy 回退掩盖损坏。
- 无可证明已学的生成快照时，回退同版本实际 legacy lesson/summary；没有正文明确显示未保存正文，不伪造摘要或课程内容。
- GET 和原学习 URL 的完成预检重定向均不得触发 POST、ensurePending、学习会话启动或生成。回复仅含声明的正文 Pick 和真实摘要，不携带题目、accepted、正确选项、bindings 或 attempts。
- legacy HTML 保留原始历史内容，以空权限 sandbox iframe 只读展示；生成正文详情无答题/完成/生成按钮。未来版本锁定、未完成学习流程保持原行为。

测试及最终验收应覆盖以上条件，并以 4450 中华术数 v1 的真实点击确认标题可进入详情，同时核对读取前后数据哈希不变。本次 PASS 仅为设计，不代表实现或浏览器验收已完成。
