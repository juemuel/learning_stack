# 提示词画布 UI 独立源码审阅

Spec：**PASS**。Quality：**PASS**。无开放源码阻断。按用户新纠正目标，主体已改为固定真实关系的可平移缩放画布，节点点击打开独立右侧栏；可进入root实际浏览器验收。视觉可读性及手机实际交互仍需该验收确认，此报告不代替截图与真实操作。

审阅基线95c272a5，本轮限定PromptFlowCanvas、PromptWorkbenchPage、App路由壳样式、专属CSS及相关测试。未修改产品、外呼、启动服务、重复测试或创建代理。

- 九个固定nodeId位置与真实nodes/edges来自workspace，连线按后端edge数据生成；answer-judge独立辅助轨，无新增可执行编排/边/调用。
- 空白区pointer capture平移，仅移动相机；按钮不触发背景pan。滚轮显式非passive，锚点缩放公式保留鼠标下世界坐标；放大/缩小、fit、居中及键盘方向键/0实现一致。缩放有边界，pan不限制虚拟空间。
- 节点位移阈值区分click与drag；键盘激活清除旧pointer状态。节点自身不可重排。
- sidebar按selected挂载，关闭/Escape返回所选节点按钮焦点；working bundle仍在父页面，关栏/换节点不会丢草稿。右栏自身滚动，提示词/规则和上下文/效果分区保留已有内容。
- 保存/显式启用/恢复、dirty禁用、冲突保留working、preview零AI等调用仍走原client。trial只由显式按钮POST，未知结果同key显式重试，URL刷新只GET且按trial.nodeId打开真实节点。restoredTrial记忆同trial，后续poll只更新结果，不反复设置选择；unmount清timer并忽略返回。
- 新content宽度class只在/author/prompts添加，其余新增CSS由prompt专有class定位。窄屏<=900px侧栏成为右侧覆盖层，宽度最多92%；画布overflow hidden、侧栏min-width/内部滚动避免宽内容扩大全页。

实际focused.txt为4文件27tests通过，覆盖pan、锚点缩放/fit、node drag与click、关栏焦点和保留编辑、刷新正确node、原preview/save/restore/冲突/试跑/卸载等回归。typecheck.txt无诊断，root报告exit0；build.txt明确隔离网页产物构建成功。读取时full-tests.txt只有运行头，尚未出现完整结果，因此本报告不声称本轮全量已经通过；交付前由root核验最终日志。

浏览器仍须检查真实鼠标拖拽/滚轮与键盘，缩放后节点及连线标签可读，打开右栏后的画布视野，390px手机右栏关闭和内部滚动、无全页横溢，以及现有trial轮询时手动改选不被后续响应拉回。这些是批准清单的实际验收项，不是已观察到的源码缺陷。后端、评分/调用预算及accepted正式配置不在本轮改动范围。
