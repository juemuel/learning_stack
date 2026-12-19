# Prompt hardening 独立审阅

结论：**PASS**，允许进入 CAS 迁移及一次新的真实生成验收。提示词编译通过不代表内容验收通过。

核对实际 C 工作树、四文件 before/after、报告及现有 adaptive quality gate。实际四文件 SHA 与 after 相同。两个默认配置分别只改三处 editable guidance，其它文本、protected schema、布局及顶层元数据不变。

新增判分指导与原指导一致：解释判断优先在允许的选择题中表达；规则短答只请求确定短值/标签/序列，不混入开放解释。检查全部 accepted.values，并明确禁止填充字数绕过门槛。客观标签仍可合法使用，禁止的是与题面解释要求不符的关键词。现有 gate 仅在题干要求解释时检查解释答案长度，本次未修改此规则。

普通新教学默认题量和末题新情境迁移受契约、允许题型及整版本 remainingLoadBudget 优先约束；题型空集与不足预算未扩容。复核节点保留数量、ID、顺序、绑定和活动正文，只可调整原有允许字段；不足预算要求交回上游，避免与 protected conservation 冲突。

场景责任按真实输入划分：draft/editor 从 original request 继承本次要求；assessment 只核对冻结要求和 edited 已体现内容，不宣称获取原 brief。未改 request layout，也未增加 AI 调用。helper 仅显式迁移 editable marker block，不在编译时重写旧冻结快照；无输入 mutation，重复迁移幂等，未知已有编辑保留。

独立执行 progressive-checkpoints.test.ts **12/12 PASS**（prompt-hardening/reviewer-tests.log）。包含六个 profile×node 真实编译案例、保护字段与布局保留、幂等、旧冻结 defaults 和真实失败 flow hash 验证、空题型/剩余预算保留。核对实现者 server tsc exit0。测试仅证明指导存在和兼容性，未代替真实 AI 教学质量判断。

后续真实验收须检查：短答题面与每个 accepted 候选一致；题型不超出允许集合；末题确实在未演示情境应用规则；正文与题组落实本次买菜/做饭要求；题量和累计预算合法。assessment 无法发现 upstream 未携带的原 brief 信息是当前布局的明确限制。

本审阅未修改产品、调用 AI、重启服务或更改 live dist。
