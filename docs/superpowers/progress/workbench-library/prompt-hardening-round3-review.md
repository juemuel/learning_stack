# 第三轮提示词强化独立审阅

结论：**PASS**，可 CAS 迁移并进行新真实采样；CFA b1候选教学 FAIL 保持不变，不发布。

实际四文件 SHA 与 snapshot-manifest.afterSha256 全部一致。两个 profile 仅三处 editable guidance 更新；原 schema/layout、非目标文本、marker、显式纯迁移和冻结快照兼容性保留。未改 gate、判分、运行时或额外 AI 调用。

新增通用指导对应实际缺陷，无 CFA 名称/参数/答案硬编码：数字精确短答明确单位、精度、舍入与输入格式，同时接受题面允许的常见数值等价表示。trim 不做数值等价的说明与实际 judgeAnswer 一致；不能可靠覆盖时只由上游在允许题型内优先改选择题，assessment 仅核验已有允许字段。明确数位和末尾零表述不会改变真实 normalize，不能靠提示词声称系统新增数值评分。

实验逐分支明确固定量、变化量和前提，切换分支重述控制条件，避免把某分支控制量推广全流程；解释/反馈/摘要一起核算。充分范围与必要条件区分在实际公式范围内进行，不要求扩展冻结目标或引入新主题。与原数值核算、预算优先和 assessment 数量/ID/顺序/绑定保护无冲突。

独立执行 progressive-checkpoints.test.ts **26/26 PASS**（prompt-hardening-round3/reviewer-tests.log）。六 profile×node 真实编译新规则、既有规则、预算/空题型、幂等、schema/layout/其他编辑保留及三份真实冻结 hash 仍通过。核对实现者 server tsc clean 和 default-part-audit。

这些测试证明配置交付与兼容，不证明下一份教材通过。新候选需要实际审阅所有数字等价答法、实验各分支计算和摘要条件；当前累计指导变长的效果也只能由新真实样本检验，不可宣传通用质量保证。本审阅未产品修改、AI、运行时或浏览器操作。
