# Task 3 前端：独立源码审阅

合规结论：**PASS**。代码质量结论：**PASS**。未发现阻断项，可以进入后续跨层及真实界面验收；不是整项工作台或教学质量的最终验收。

审阅范围：task-3-brief.md、task3-review-package.diff、当前 PromptWorkbenchPage.tsx、prompt-client.ts、已锁定 prompt-contracts.ts，以及导航/CSS和对应测试。未修改产品源码、运行数据，未启动服务或调用 AI。参照 react-best-practices 的 hooks、副作用、可访问性检查；没有将尚未完成的后端 Task1/2 当作前端缺陷。

## 合规与副作用

- working 内容独立复制，dirty按文本与profile比较；选节点不丢编辑，输入只更新本地。保存成功才 adopt，409/网络失败保留 working，未保存不允许启用/恢复；启用传实际 saved draft 与 active expected revision，失败不显示成功。重新载入仅更新服务状态并保留编辑，撤销为明确本地动作。
- 九节点来自服务 registry，answer-judge单独轨道；readonly保护段用pre而非textarea，变量与共享影响节点可见，配置profile只读。导航及课程库入口新增，没有改变旧学习或完成详情路由。
- preview只调用专用预览方法，实际system/user/providerThinking及示例/custom来源可见；无效JSON在客户端发送前拒绝。provider缺失仍可编辑/预览，试跑按钮禁用。
- 唯一试跑POST在显式按钮回调，busyRef同步阻止双击并发；未知响应保留原intent，同payload下一次显式点击沿用clientRequestId，没有自动POST。成功得到trialId后才更新URL；刷新已有trialId只GET。
- 轮询以trialId为依赖，pending时定时GET，terminal停止，unmount或id改变时取消后续更新和timer。实际已发GET无需为保持只读再abort，不会转成额外AI。试跑结果展示raw/model/time/hashes/形状状态，并始终标明未作完整教学验收。

## 代码质量

client对成功响应使用Zod校验，服务错误保留HTTP状态/可读原因，trialId经encodeURIComponent；没有把错误响应强制cast为DTO。组件无条件调用hooks，effect清理正确，客户端实例只初始化一次；busy操作串行处理，不把编辑事件放进生成effect。原文以React文本渲染，不执行HTML或候选指令。

原生button可键盘聚焦，aria-pressed标选择态，输入有label，错误/状态有语义。CSS用minmax(0,...)与min-width:0控制内容列、长hash/文本可换行、<=700px单列，节点焦点样式明确，无图库新增。实际窄屏尺寸和全页溢出还须Task4浏览器确认，源码检查不能代替截图及键盘实测。

## 验证证据及剩余验收

frontend-focused.txt实际显示4文件28/28通过（15:00:52），涵盖共享编辑保留、preview零trial、保存/启用冲突、trial显式同key重试、刷新GET、unmount停止、provider缺失、clientURL/body/error与App导航。frontend-build.txt显示Vite网页构建成功。frontend-typecheck.txt未输出诊断；类型检查退出0以实施代理报告为来源，不把空文件独立改称执行证明。本次按要求未重复运行同一已通过代码测试。

实际生产compiler一致性、API幂等reservation、profile保护和trial真实单外呼由后端及Task4跨HTTP验收负责；此处只证明前端没有隐藏调用。整体交付仍需独立whole-change审阅、完整回归/类型/构建和真实desktop/mobile/keyboard工作流，再按计划安全加载4450。
