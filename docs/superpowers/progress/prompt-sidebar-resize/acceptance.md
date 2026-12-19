# 节点侧栏拖拽调宽验收

2026-10-09，用户要求侧栏拖拽以浏览更多信息；源提交90c3df01。独立review.md为Spec PASS / Quality PASS。改动仅前端sidebar宽度、抓手及测试，无后端/配置/API/AI/camera更改。

RED实际两新增行为失败；focused.txt最终4文件30项通过，无未捕获异常；typecheck与隔离build均exit0。包括宽度方向/夹限、松手与cancel停止、关开保留、键盘/Home/焦点、390px缩窄再扩大恢复preferred。首次cancel空指针问题已在验证中发现并修复；最终源码stage检查仅发现新组件尾部多空行，已去除，不改行为。

真实浏览器：1440×900默认420px，拖手柄(1008,550)→(768,550)成为660px，画布仍516px，全页宽1440；键盘ArrowRight缩24至636px，关闭再打开保持636。手机390×844自动夹至340px，恢复桌面仍636；手机抓手(46,550)→(106,550)实际收窄至280，Home回340（默认420经窄屏夹限）。无横溢/浏览器error，desktop-expanded.png/mobile.png留证。隔离网关计数始终0，本轮无真实AI试跑。

核验任务终态及原144文件后精确重启4450，加载新网页资产；正式页面抓手键盘调宽420→444已验证，formal.png留证。formal-after.json为144文件改变0、原accepted配置hash、draft:null、9nodes。临时4451随后关闭，正式服务保持运行。

操作：http://127.0.0.1:4450/author/prompts，点击节点，拖侧栏左边缘抓手。宽度仅当前页面会话保留，不声称刷新后持久化。
