# 新主题输入入口设计审阅

**Design PASS，以下状态保护属于实现验收条件。** 审阅依据为 root 本次明确范围及只读现有 PromptFlowRunPanel；本结论不是尚未完成实现的源码 PASS。

突出“①填写课程需求”及“②运行 / ③查看结果”符合普通用户入口需求；保留 textarea 可访问名“你想学什么”，视觉编号不能污染或替代输入标签。流程说明应仍表达当前活动范围、未自动发布，不暗示一次生成整课。

新主题动作只准备下一次表单：adaptive-activity / course-contract / simple / history override off / first-slot-only，清除编辑续跑准备来源，保留已输入 userBrief、手写历史文字及其他可恢复文本；不改旧 flow/run、URL、冻结快照或服务端记录，不发 POST/AI。用户明确填写的新句应逐字通过现有 simple-input 映射，空白检查仍沿用现有逻辑。

按钮 disabled 与实际 handler 均检查 busy（含同步 busyRef）、running/queued、submission（submitting/unknown）及 !enabled。状态读取中断/读取中、有 flowId 但未取得同身份 visibleRun 时也属于未确认窗口，不应用新入口绕开。unknown 的 intent/key 必须保留，不能通过“新主题”解除未知提交。

准备成功通过既有 formSignature 使旧 preview/异步编辑输入读取失效；无需另建提交控制器。焦点应在条件显示的 textarea 真正挂载后移动，且只响应显式新主题动作，避免普通输入、更新记录或切换节点时抢焦点。高级历史 override 关闭但保留文本，避免前一主题手写摘要混入新主题。

范围仅 Panel/styles/必要测试，不改 prompt、后端、协议或原生成结果。最终源码审阅需确认晚到响应不覆盖新表单、查询参数和旧 flow 保留、无自动调用、输入标签/焦点、移动端布局边界，以及新入口无法绕过 unknown/运行中保护。root 负责实际浏览器和已授权周易主题真实运行。
