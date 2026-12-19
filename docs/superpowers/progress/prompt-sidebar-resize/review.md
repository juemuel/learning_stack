# Sidebar resize 独立定点源码审阅

Spec：**PASS**。Quality：**PASS**。无阻断；可继续root实际浏览器验收。

基线0748df01，仅检查新增PromptSidebarResizeHandle、页面宽度状态/测量接线、专用CSS和resize测试。未修改产品、重跑测试、启动服务或外呼。

- 左边缘移动计算为起始width + 起始x - 当前x，向左扩大、向右缩小；更新夹在minimum/maximum之间。pointer capture保证移出10px把手仍可拖动；up释放并清理，cancel/lostcapture清理，不会在松手后继续改变宽度。
- preferredSidebarWidth位于页面父组件，同一页面关栏/换节点保留；有效宽度另作夹限。窗口resize及workspace ResizeObserver仅更新limits，窗口恢复后回到原preferred，不把临时窄屏尺寸覆盖为永久偏好。
- 桌面maximum为workspace宽减292，保留画布及12px间隙；窄屏最大92%，min也不得超过max。CSS变量同时控制grid列与overlay宽，aside min-width:0，内部scroll区仍overflow-y:auto。
- separator可聚焦，提供orientation/value范围和像素读数；Left/Right每次24px，Home回到受当前视口夹限的420px。resize事件阻止无关传播；打开侧栏仍显式聚焦关闭按钮，Escape/关闭返回原节点行为保留。
- 只改变独立页面宽度状态，不调用client、gateway或修改画布相机状态。preview/save/activate/restore/trial及working内容没有新增路径。

实际日志：RED 2失败/12通过，最终focused 4文件30tests通过；typecheck无诊断，root报告exit0；隔离build日志明确成功。新测试验证正确方向、松手、夹限、cancel、关栏保留、键盘/Home/焦点及窗口缩窄再恢复preferred，同时断言不触发preview/trial。lostcapture路径经静态核对，未把未单独覆盖的分支称为独立测试通过。

真实浏览器待验收：实际pointer捕获越出把手后持续拖动与释放、desktop固定宽度和内滚动、390px夹限及无横溢。此为界面验收待办，未观察到需要阻断的源码问题。当前要求为页面会话内保留，未承诺刷新后跨页面持久化。
