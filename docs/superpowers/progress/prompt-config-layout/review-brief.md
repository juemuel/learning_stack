# 配置区去冗余与只读 JSON 弹窗：独立审阅范围

用户要求逐步优化：配置区重复信息去冗余、布局收口、弹窗预览配置文件。基线 f9e2dbc5，C worktree/apps/learning-studio，仅前端；后端契约、调用、业务7/3分组不变。

核对一处状态摘要能区分未保存编辑、已保存未生效草稿和当前生效；原保存/启用/撤销/恢复/reload行为与冲突保护保持。完整hash与revision不在主页面重复；历史/重读移入更多操作。JSON弹窗只读，默认真实working，允许active/draft对照（缺草稿不能误展示active）；dirty working不能冒用旧版本hash，JSON符合PromptBundle实际结构，不增加落盘文件或AI调用。native dialog关闭/Escape/焦点恢复和内部滚动/mobile可用；对Page已有Escape侧栏关闭行为无干扰。两种模式都可打开。原flowId/trialId、编辑持久、冻结记录与async guards守恒。

读 owner report、最终hash与实际red/green/typecheck/build证据及源 diff，独立审核 Spec/Quality。不要编辑源码、启动服务、AI调用或重复全套测试。实际browser/4450发布root负责。发现具体阻塞即报并给文件行；PASS写同目录review.md。
