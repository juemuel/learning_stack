# Prompt 工作台：独立设计审阅

最终结论：**设计审阅 PASS，可以按既有授权创建 implementation plan 并交独立审阅。** 初审两项澄清已由 root 补文，独立复读全文和补充段后确认闭合。本方案为用户新要求的提示词配置/编辑工作台，不是此前五次调用质量闭环；沿用既有设计→计划→子代理审阅→执行授权，不增加人为批准步骤。审阅只读，未改源码、正式运行数据或外呼 AI。

审阅对象：specs/2026-10-09-prompt-workbench-design.md；对照 backend/frontend inventory 及实际六处 gateway.complete、九个逻辑节点与 AnswerJudge 重试代码。

## 已满足范围

九节点、人工 user 指令及共享规则均纳入文件配置，真实 schema/评分/身份/触发条件留在代码。生产和预览复用 builder，未知变量/片段/保护项严格拒绝，默认请求等价测试与 dist JSON/异 cwd 部署检查包含在验收中。固定 registry 图展示真实条件和重试，不能改拓扑。

working/draft/active 三态、不可变 hash revision、双指针冲突、恢复仅到草稿明确。一次 generate/judge 和 contract 外层自纠、outline 嵌套流程固定同一 snapshot；异步恢复从头新 attempt 可读取新 active，保留旧 attempt 来源、不复用旧中间产物，未承诺跨 attempt 固定。旧 frozen inputHash 与已发布 manifest 不改，历史缺证据标未知。

preview/save/activate/restore 不外呼；trial 直接一次 gateway，不隐带 judge/contract 重试，隔离记录、幂等、启动中断不自动重发、不写正式学习事实。示例/自定义依赖来源和未做完整教学验收的提示明确，没有把节点 JSON 通过当课程质量通过。

## 初审问题与复审闭合

1. **正式无指针时的默认来源。** 前段说无 pointer 用 builtin、默认迁移等价当前源码；末段要求4450继续用先前 accepted prompt，而当前源码包含未达到质量的实验提示词。两者不能同时笼统成立。须指定可验证的 accepted-live 与 experiment bundle 来源/完整内容/哈希，以及首次无 pointer 时正式 PromptSource 的选择。实验只作为草稿可见，不能通过部署或 GET 悄悄启用。默认等价测试分别针对确定的基线。若不能可靠恢复旧 accepted 全文，正式启动应明确阻断而非猜测或使用实验默认替代。
2. **外呼前的持久绑定和失败行为。** 指定所有新 operation/attempt 在第一次外呼之前保存实际使用的完整 immutable bundle 和独立绑定/请求来源；包含无 pointer 的 builtin，不能只持有内存常量或 hash。此写入属于真实创作动作，不属于 GET/init/preview。保存失败应 failclosed 且零外呼，不能事后标成“来源未知”的成功。这样部署变更和 active 改动后仍可恢复旧 attempt 的真实配置，而不改旧 inputHash。

复审闭合：文档现在明确 accepted 来源为3653eb9b、development来源为已知实验提交，bundle 带受保护 baseProfile；正式无pointer管理source返回accepted，direct constructor开发兼容缺省development，buildServer必须统一显式注入管理source。各基线按完整system/user布局/规则/providerThinking深等验收，experimental只能显式restore为draft后再activate，builtin-default指accepted，无draft时仍返回null。没有用部署或GET初始化悄悄启用实验。

文档也明确同步capture在任何await之前、外呼前持久完整immutable bundle及node/config/request/operation-or-attempt关联、留存失败零外呼；builtin首次真实使用同样留存，browse/preview不作该写入。启用持久化后才换cache，await期间配置不可漂移；外层contract冻结及同版反馈、outline嵌套、恢复完整新attempt来源区分均明确。judge只留hash来源而不保存学员原文或反馈。

评分措辞已精确为规则引擎/触发/解析/required禁AI升级保护，承认可编辑judge文本可能改变可选语义verdict。上述两项设计缺口均闭合，无新增设计阻断。

## 计划必须明确的细节

- draft/active 乐观锁、immutable 创建及 pointer 替换的原子并发顺序；trial clientRequestId reservation 必须在调度前持久化，相同 key 并发最多一外呼，重启中断后同 key 不自动重发。返回失败或丢失 HTTP 回包不能让客户端生成新 key 隐藏重试。
- 将 caller input 和配置同在第一次 await 前冻结，嵌套及外层自纠使用同源请求；真实 gateway 发送前保留 requestHash，hash 来自实际 system/user/providerThinking，而非 API身份。
- answer-judge 可编辑文本会影响可选语义判定。保护的是规则引擎、AI 升级触发/次数/解析边界及 required adaptive 禁AI升级；不能承诺 prompt 编辑对语义 verdict 内容无影响。生产仍不持久化学习者原文/反馈，试跑只能保存用户明确提供的 demo/custom 内容。
- 自纠消息、引用隔离标记、错误/正确证据说明、用户标签和输出约束全部外置只保留真实代码操作，避免配置页只改一份而真实请求用另一份硬编码文字；保护片段服务器强校验，不依赖 UI readonly。
- trial 每节点只做其适用形状校验，缺上游输入拒绝或明确示例，不为模拟完整流程自动生成；raw 与配置/request/response hash 一致，失败响应仍原文留存。

上述计划细节不要求另一次人类批准，需在设计通过后的 implementation plan 和独立 plan review 中落实。工作台可验收与教学质量仍是不同结论，历史失败不覆盖，五次质量闭环本轮不执行。
