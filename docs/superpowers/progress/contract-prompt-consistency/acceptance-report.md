# 本次课程设计错误与后续承接验收

2026-10-11。用户原句：`我想从零学习期货知识，请循序渐进的教导我`。

## 结论

用户反馈的 low time_availability 未正确暴露及 intent.subject 非法证据路径，已通过课程设计提示词修订完成本次真实复验。随后继续处理实际出现的来源枚举、覆盖原文标点、必做自检及排除项否定声明误报。继承真实成功上游，分段推进到首个 Activity 定稿；最终结构和确定性检查通过，semantic not-run。没有手写样本替代 AI，没有将非法 intent 路径猜成契约字段，没有提高假设置信度过门。

配置保存为工作台草稿，刷新工作台即可加载。当前草稿 hash：`3c88ef4841d38cbaf5086831e4d22ff7684a9bfd23538503edb87eac0045233c`。未激活整份教学实验草稿为生产默认；已接受基线和正式生产激活状态保持原值。

## 可查看的实际记录

| 运行 | 范围与实际结果 | AI 调用 |
|---|---|---:|
| flow-b0872f24-6763-4a82-8f6a-accb6054918e | 第一候选：原 low/intent 问题改善，但 evidence.source 出现 project-default，schema 拒绝；完整保留 | 1 |
| [flow-e53a678b-ed3c-4917-b32a-e8dc25354dde](http://127.0.0.1:4450/author/prompts?flowId=flow-e53a678b-ed3c-4917-b32a-e8dc25354dde) | 课程设计、大纲通过；规划目标漏末尾句号，精确覆盖检查拒绝 | 3 |
| [flow-87e799ef-15c2-4efa-a73d-30e703588dab](http://127.0.0.1:4450/author/prompts?flowId=flow-87e799ef-15c2-4efa-a73d-30e703588dab) | 使用上项真实 PlanContext；规划与起草通过，定稿拒绝 required self-check，并误报禁止实盘用途声明 | 3 |
| [flow-da243e40-aecd-4eae-9684-2b27f8debb5a](http://127.0.0.1:4450/author/prompts?flowId=flow-da243e40-aecd-4eae-9684-2b27f8debb5a) | 使用上项实际失败 edited payload 及原始冻结 originalRequest；AI 编辑修订、活动定稿通过 | 1 |

合计8次真实AI调用，同一模型 dots3-note-prev。不是宣称同一条新流程一次全部成功；每次继续均明确标记实际前置输入，原失败记录未改成成功。

最终编辑231.122秒，总流程231.327秒。保留4道题，其中 self-check slot_0-q3 为选做 required:false，其余3题为规则判分必做题。原“请勿用于实盘交易”声明完整保留。浏览器已打开“活动定稿 → 输入与输出”，可以展开教材及题目。

## 变更

配置只改三个可编辑 guidance：

- course-contract.system.guidance：合法实际 Contract 路径白名单、禁止 intent.*；每条 low 同 key 暴露 needs-confirmation/blocking；分开检查两组来源枚举。
- activity-plan.system.guidance：coverage 原文联接键包括标点，显示标题及局部目标仍自然措辞。
- activity-editor.system.guidance：逐题按实际 type 检查 required，保留开放自检为选做，不伪造客观题，不删除准确边界声明。

代码修复：实际 C worktree 的 src/modules/adaptive/adaptive-quality-gate.ts。仅对 prose.paragraphs 和 summary.points 中完整独立的“请勿用于/不得用于/不要用于 + 排除项”用途声明做窄豁免；标题与其他字段严格检查，禁止跨字段拼接，引用和列出的字面反转不豁免，其他肯定提及继续拒绝。这不是完整语义判断或普遍否定识别。

原文没有被代码改写；required self-check 仍由质量门拒绝，最后修订由真实 AI 完成。没有新增默认 AI 调用或隐藏自动重试机制。

## 验证及审阅

- 原始用户失败重放：仍准确拒绝两项错误，留存 original-response.txt/original-snapshot.json/original-gate-detail.json。
- 配置完整校验：schema、其余提示词及原用户输入保持一致；每次保存遵守 revision 并发保护。
- 误报回归 TDD：15项中原实现6项预期失败；修复后15项通过，含肯定教程、标题、字面反转、引用、跨字段、正则字符、多个排除项及保留 required self-check 拒绝。
- 34个相关测试文件472项通过，服务端 TypeScript 类型检查通过。
- 设计、计划、配置及代码均由子代理独立审阅；最终真实课程设计和定稿另作原文/hash/质量门重放验收，均 PASS。
- 4450服务已精确核对进程并重启，启动进程18532；未改.env，超时240秒仅进程继承。无需用户再次重启。

源码与测试副本、SHA256清单、前后备份、测试日志、全部实际流程请求/响应/校验产物都保存在本目录。详细审阅记录见 reviews.md。

## 尚未等同完成的事项

本次只完成首个 Activity，未发布教材，未生成其余活动。结构/确定性通过不代表教学质量达到原 HTML，也不代表模型后续百分之百遵循协议；需要用户查看实际内容验收。整条新流程在最新配置下的一次性全程稳定性尚未经过重复采样。

额外记录的界面观察：打开历史/续跑链接时，一句需求输入框显示的是下一次运行输入，不自动回填正在查看的主题；“活动定稿”的“测试效果”分区说明没有独立AI试跑，实际教材应在“输入与输出”查看。这两项未在本轮改变界面。
