# Trial状态反馈独立源码审阅

Spec：**BLOCKED**。Quality：**BLOCKED**。存在1个本轮跨节点异步展示回归（P2），修复后可定点复审。

范围：相对0729961e的PromptTrialProgress、Page/Canvas/CSS及相关测试；只读，未改产品/commit/启动服务/外呼或重复完整测试。

## P2：允许等待期间换节点后，迟到的预览会展示在另一节点侧栏

文件：apps/learning-studio/src/web/pages/PromptWorkbenchPage.tsx:150、170、192。

本轮去掉Canvas的disabled={busy}，允许POST等待时查看其他节点，这是预期交互。但它也让preview请求未完成时可以换节点。旧预览完成后line170仍直接setPreview(await client.preview(input()))，line192仅检查preview存在而未检查preview.nodeId等于当前node.id。

具体复现顺序（静态调用链确定）：选择A并进入效果tab → 点击预览，延迟preview promise → 点击画布B并进入效果tab → 释放A的preview响应。onSelect虽先清空preview，但迟到结果随后覆盖回来，B侧栏显示A的system/user且没有节点身份提示。此时点击“真实试跑当前节点”实际提交B，用户看到的预览与实际提交节点不一致。该路径是本次去掉busy节点锁后新可达，已有36个focused用例没有覆盖延迟preview后切节点。

建议保留生成时自由切节点，给preview独立的结果归属/失效保护，至少保证preview.nodeId匹配当前节点才显示；若使用generation应只作用于preview，不能破坏trial固定真实nodeId和同key确认。补deferred preview A→切B→A返回的回归，B侧栏不得显示A请求，且不增加AI/试跑请求。

## 其余本轮检查

- 新POST在await前清旧trial/raw、清URL trialId、增加trialGeneration并显示submitting；旧GET有cancelled及generation双检查，不能回填上一次结果。
- submitted/accepted状态使用实际payload/result.nodeId，画布徽标与全局状态不依赖当前选中节点；queued/running与真正终态格式失败/生成失败区分，没有伪进度百分比。
- elapsed以server startedAt优先，本地提交时间兜底；终态使用后端duration并停止interval，卸载cleanup。每秒timer aria-live off，阶段信息polite，reduced-motion停止spinner动画。
- unknown手动确认复用lastTrialIntent原payload及key，即使编辑或换节点也不生成新key；不自动POST。GET中断标待确认、停止活动动画，显式重读仅触发GET，不以读失败误称生成失败。
- 后端/网关调用预算及生产源未改；本轮问题是预览归属展示，不是发现额外自动AI调用。

focused.txt实际5文件36tests通过；typecheck root报告exit0；隔离build.txt明确成功。读取full-tests.txt时仅运行头，完整结果待root核验，本报告不将全量称为通过。实际浏览器验收仍由root执行。
