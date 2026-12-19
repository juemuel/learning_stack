# Task 1 默认配置与生产编译接线：独立源码审阅

合规结论：**BLOCKED**。代码质量结论：**需修复保护片段提取后复审**。一个具体缺口阻断 Task1 放行；其余已检查范围未发现需要修改的阻断项。未修改产品源码或运行数据、未启动服务、未外呼AI；没有重复已通过的测试。

审阅范围：task-1-brief.md、task1-evidence.md、task1-review-package.diff；分段读取 prompt-bundle/compiler/catalog/examples、两份 request layout、defaults 键及实际文本、全部真实 generator/factory/freeze 接缝、grounding、contract 外层自纠、共享接口及NodeNext配置；对照18条原提交请求采样方法及新测试。

## 必须修复：[P2] development保护项没有保护真正的根输出结构

具体位置：apps/learning-studio/src/modules/prompts/defaults/development.json 第16、17、68、69行；相关保护执行在 prompt-bundle.ts 的 validatePromptBundle 中，UI只读判定在 prompt-catalog.ts 的 promptParts。

activity-draft.system.schema.1 与 activity-editor.system.schema.1 实际都是 `{{fragment:shared.teaching-style.guidance}}`，并非输出schema。真正的 `{ "activity": Activity, "questions": Question[], "coveredGoals": string[], "teachingSummary": string }` 留在对应可编辑 .system.guidance 中。validatePromptBundle只拒绝名字含 .schema 的字段变更，因此删除或修改真正根输出声明而保留既有fragment变量，会被判为合法配置；工作台也会把其展示为可编辑指导。实际运行Zod及守恒仍会拦非法响应，但这不能兑现设计要求的“输出schema只读保护片段、API不可修改”。

最小修复：从development draft/editor中正确抽取实际根envelope为受保护fragment，把教学风格引用保留为指导/共享指导；调整组合后必须与development原始请求逐字深等。对应accepted片段正确含envelope，也需一起回归。补两节点实际envelope变更/删除拒绝的红绿测试，而非只测shared.payload.schema不能改。保持原18goldenfixture不手调。

另外activity-assessment.system.01.guidance在两profile中把严格四字段root列表内嵌为可编辑文字（development第31行）；该节点虽不使用大段payload词汇，也应把固定root说明拆成保护片段，保留其它语义审题指导可编辑，与原请求逐字等价。这是同一保护提取问题的完整边界，不需要更改实际第三阶段守恒代码。

## 已满足的其余范围

- 九个逻辑节点通过同compiler产生请求，人工system/user标签、修改指令、adaptive证据说明/共享规则、自纠反馈、参考资料标记来自配置。没有eval/动态文件或网络模板；未知key/变量、缺required变量、循环/超限及真实保护项变更拒绝。引用隔离标记和裁剪代码保留。
- accepted/development分别保持不同user布局，不能accepted只换system却发送实验风格字段。direct constructor development/noop source是明确开发兼容接缝；正式accepted管理注入与持久recordUse由后续Task2负责，本次不因尚未实现Task2误判Task1。
- 所有真实complete之前await recordUse；snapshot/必要input在第一次await前固定。adaptive全阶段同snapshot和operationId，plan单操作；contract外层freeze同时冻结重试文案/输入，并由source保持同operation；默认legacy learning-design与outline的配置及operation关联一致。caller等待修改不污染已构造请求/返回身份。
- 普通2次/符号3次、contract原外层2次、judge仅非法响应重试至2次保持；网络/留存失败不增加外呼。第三阶段封闭四字段、body/coverage/题目ID数量顺序守恒、最终归一化及rawphase/requestHash流程没有弱化；原inputHash/manifest/schema/判分未改。
- 共享示例的editor/assessment originalRequest由所选snapshot真正编译，未把development默认前置请求混到accepted预览。工厂继续显式fake/null/provider缺失纪律。JSON import与resolveJsonModule正确纳入NodeNext；实际dist及异cwd验证仍按Task4完成。

## 证据及限制

已读focused日志：20文件252/252通过（15:07:16），包括18真实原提交请求比较、shared指导实际进入请求、await变更固定、nestedoperation关联、外层自纠及directcontract身份保留。采样脚本使用git原source及只捕获请求即抛出的gateway，没有外部AI或手调golden输出。typecheck日志显示应用与server tsc命令，无诊断，实施者报告退出0。

完整suite现有记录仍有失败：Task2未实现导致4个预期404，另两个原adaptive并发错误；实际2文件5tests定向原样重跑通过。没有将其声称全量绿色。保护片段编辑后的上述绕过不在当前golden默认等价测试覆盖中，252通过不能消除该源码缺口。

修复这一个保护边界并保持原请求等价、通过必要focused/typecheck后，独立复审即可继续Task2；不需要重新批准整个设计，也不增加AI调用或更改原失败教学证据。
