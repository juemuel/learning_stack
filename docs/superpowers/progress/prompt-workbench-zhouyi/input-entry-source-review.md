# 课程输入入口最终源码审阅

**Spec PASS；Quality PASS。未发现 critical / important 阻塞。** 本结论适用于停写补丁与隔离构建；原生浏览器和周易主题真实生成仍由 root 验收，不据此预判教材质量。

独立读取设计审阅、implementation report、完整 tracked diff、新测试与实际验证日志。C worktree HEAD 为 `e9245a185054deb1aa03d659b4b336e24c68b6d8`；git 状态仅 Panel/styles 修改及新 topic test，符合范围。未改源码/index/HEAD，未启动服务/AI，未重复测试。

独立计算 entry-final-source-hashes.json SHA256 为 `ebfbf4d88502756e2bd0a3c541fef466e97ee44ee2aaeb4ee4543dfbfdff9e4d`。三份源码均与清单一致：Panel `9314b4d9…`、styles `5d6b55b6…`、new-topic test `efd37eae…`；三份 web-entry 产物 index.html、index-BGkw-vCA.js、index-B51mYinO.css 也全部匹配。

源码行号以 C worktree/apps/learning-studio 为根：

- `src/web/components/PromptFlowRunPanel.tsx:159` 的 newTopicBlocked 覆盖 busy、queued/running、任何 submission（包括 unknown）、reading、readError、!enabled，以及存在 flowId 但尚无同身份 visibleRun 的恢复窗口。`:161` handler 再检查同步 busyRef 和上述条件，不能仅绕过按钮 disabled 发起重置。
- `:162`–`:166` 只复位下一次表单为 adaptive/course-contract/simple、history override off、first-slot-only；清 preparedEditor、旧局部提示、preview 并折叠设置。没有改 userBrief、contextText、historyText、run、URL、intent 或冻结配置，也未调用客户端方法。保持旧记录与输入文本符合设计，不会把新主题动作当作重新执行或发布。
- `:95` 焦点 effect 仅依赖显式 newTopicFocusRequest 计数，挂载后聚焦 textarea。普通 typing、状态轮询及其他表单更新不会再次抢焦点。原 formSignature 对 preview/editor GET 的失效保护保持；新主题额外递增 previewGeneration，可清理即使签名不变的旧预览。
- `:236` 保留“你想学什么”的独立 label，①标题及②③说明位于 label 外。placeholder 是通用例子，没有把本次周易需求硬编码进产品。原 simple-input 逐字传入 userBrief、判空无提交逻辑未改。
- 现有 start 的 intent/key/unknown 恢复、query merge、旧 flow 展示、CAS/working、侧栏焦点及辅助节点逻辑未变。scope 文案仍为首个活动、不会一次生成全部活动、未自动发布。新按钮不会复位未知提交，测试实证确认原冻结 payload 完整重发。
- `src/web/styles.css:1240` 起仅添加入口卡片及新主题按钮样式；标题行支持 flex-wrap，没有改画布尺寸/全局移动端布局或隐藏 flow 行为。实际窄屏空间、视觉突出程度与点击区域交 root 浏览器验收，源码审阅不替代截图。

已读新测试全文，涵盖高级→simple 保留文本/旧 query/trialId/记录、零客户端请求、prepared 来源清除但原 JSON 保留、busy/运行/读取中断/初始加载/disabled/unknown 禁用、同 key 原 payload 确认、空输入不预填及显式一次聚焦。原测试未删。实际日志 entry-red.txt 为 6 failed；最终 entry-green.txt 为 6 files / 118 passed。typecheck、tracked diffcheck、新文件空白检查及隔离 build 的日志/报告一致。Vite 保留现有 chunk advisory（503.69 kB JS），未发现因此产生的本次功能阻塞。

Declined-to-judge：本次未自行运行 native browser、付费 AI 或 full suite；不评价未来周易生成的事实/教学质量、全课完成、学员掌握或与参考 HTML 的等同性。发布后仍须验证输入区与新主题真实操作，再使用用户原句显式运行并保留真实结果/失败，不把源码 PASS 写成内容 PASS。
