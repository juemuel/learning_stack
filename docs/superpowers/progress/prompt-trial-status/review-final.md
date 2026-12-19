# Trial状态反馈 P2 定点复审

Spec：**PASS**。Quality：**PASS**。首次review.md唯一P2已关闭，无新增阻断。保留首次报告作为问题历史；可继续root实际浏览器验收。

本轮只读复核Page新增previewGeneration/selected失效、异步结果检查、render节点匹配及deferred回归。未执行测试、启动服务、调用AI或修改产品。

- selected变化使preview请求generation失效并清空旧结果；每次preview捕获新generation，仅当前generation且返回nodeId匹配原payload时设置状态。
- 展示再检查preview.nodeId === node.id，防止错误节点内容出现在当前侧栏。正常试跑期间仍可换节点，trial自己的generation、实际node归属和同key确认没有改变。
- preview-race-red.txt实际复现旧缺陷：迟到A system仍存在，新增测试1失败。最终focused.txt为5文件37tests通过，新测试精确走A请求挂起→切B→A返回，断言A system/user不显示、B仍选中、零trial POST。
- 隔离build日志明确成功；root报告typecheck exit0。本次读取full-tests.txt为125文件通过/1既有跳过、1142通过/5既有跳过，但该运行开始17:28，早于17:29:37的新回归RED，属于修复前全量证据；没有把它当成最终修复后完整套件。修复后focused37已通过，root可按本轮范围决定后续核验。

原审阅其余状态反馈、计时cleanup、GET中断重读、未知POST复用原payload/key及reduced-motion结论维持。源码gate通过不代替真实页面交互检查。
