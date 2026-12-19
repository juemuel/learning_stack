# 课程契约 evidence 路径：有界提示词审阅

**PASS。** 所审追加说明与现有 schema/确定性 gate 一致，可追加到工作台 course-contract.system.guidance 的未启用试验草稿，用于下一次显式运行；不需要改代码、gate 或正式 active。

审阅文本 `contract-path-adjustment.txt` SHA256：**0DF32B7343728A674908688F5E44C0FEE694002DAFA443398B16925D35C982CC**。

独立读取 `round-2-attempt-1/run.json` 及实际 AI raw：flow **flow-52f9dfac-a654-44c8-a4d8-bd9fc1ef6ba9** failed，**1 次 AI 调用、81.915 秒**；contract gate 的实际错误为 evidence.rulePath 锚点非法（loadRules）。raw 中对应 evidence 的 source 为 ai-inferred，其他 evidence 使用 competencyGoal、contentPolicy.requiredSections 等契约内部路径。

`src/modules/syllabus/syllabus-schema.ts:153` 将 rulePath 定义为字符串；`contract-quality-gate.ts:32` 的允许顶层集合包含 contentPolicy、不包含 loadRules、contract 或 learningDesign，`:130`–`:135` 按点号/方括号前的第一段校验锚点。因此引用 `contentPolicy.loadRules` 或其实际子路径符合现有规则；直接 `loadRules`、加 `contract.` 或 `learningDesign.` 前缀均不符合此 gate。

追加段只要求完整父级路径、真实存在的契约字段，不指定课程内容、数值、题目或答案；明确不删除来源、不改已有值、不捏造用户依据，保留 ai-inferred 与用户来源的区别。它修正模型输出格式指引，未建议后处理篡改失败 raw 或降低门槛。完整路径的存在性要求比 gate 仅检查顶层更严格，但与契约语义一致。

应继续保留本次失败与原冻结 hash，下一次记录新试验草稿/hash 和新的显式请求身份；不自动启用正式 active。后续模型可能仍产生其他问题，本次 PASS 不保证整条流程或教学质量通过。

审阅仅只读文件并写本报告；未改源、保存/启用配置、重启服务、测试或调用 AI。
