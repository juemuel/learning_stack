# 配置弹窗 JSON 树形预览：独立审阅

用户要求优化已有弹窗样式布局与JSON预览体验（可折叠对象）。基线ebd82dc5，C worktree/frontend-only。布局：来源左对齐紧凑，完整版本ID/hash收版本信息，阅读区独立滚动。JSON默认树形，objects/arrays类型与数量，可折叠；长字符串摘要展开原文；全部展开/折叠；原始JSON切换保持准确文本。顶层和texts默认可见，其69个长提示词不默认铺满全文。

审查真实数据守恒：schema/baseProfile/texts无处理变更，null/boolean/number/array/object基本类型、空容器、含点号键路径不串用，React文本安全。工作/生效/草稿来源语义、未保存不借hash、切换重开默认状态、nativeEscape/focus不变。控件键盘可用，语义不伪称ARIA tree却缺键盘模型。只读展示不得保存/启用/AI/新增文件。现主图7/3和query/CAS守恒。

Owner ALL SOURCE STOP 后阅读report/diff/finalmanifest/实际red-green-typecheck-build，独立Spec/Quality判定同目录review.md；不编辑源码/服务/AI/大范围复测。实际桌面/手机浏览器与4450更新root负责。具体阻塞即报。
