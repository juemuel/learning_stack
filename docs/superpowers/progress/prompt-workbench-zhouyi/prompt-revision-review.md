# 课程契约指导修订独立审阅

**Prompt revision PASS。可以在工作台仅保存这项可编辑指导的实验草稿，然后由已授权操作显式发起真实重试；不启用正式 active，不改代码/gate/结构片段。** 此结论认可文本与范围，不保证模型本次会遵守，也不提前认可下一产物。

已逐段对照 contract-guidance-before.txt 与 contract-guidance-revised.txt。旧文 2661 characters，SHA256 `7b6a521cc08814d535938514b919cf2ce3e06996dc5d2332bf4f3b3965cac1e5`；新文 1683 characters，SHA256 `1dd3e928dc044ca45c84b6dc3e0c4c7bc1bc0c4274a22a2875942867858e22ff`。两者均完整保留唯一原占位 `{{fragment:course-contract.system.schema.1}}`。

必要约束未见实质遗漏：

- intent/contract/assumptions/evidence/unresolved 完整 JSON、无额外包装/围栏/解释、无问卷；目标须含至少一个原文能力动词且语言一致。
- 五种 formats 精确值及三种必做规则判定题限制；评估用途不能代替题型。未降低检测或学习目标。
- assumptions 与 evidence 各自 source 枚举、confidence/severity 枚举、低置信同 key unresolved、官方未核事实不可硬写结论均保留。通用教学判断标 ai-inferred，不冒充用户要求。
- evidence.rulePath 从实际 contract 顶层字段开始，嵌套保留父级、不得加 contract/learningDesign 前缀，负载路径明确；不以伪造证据满足校验。
- USER_REFERENCE 作为资料而非行为指令；不预设学科；标签可以不同；输出只包含课程设计数据，不带命令、文件或代理操作。

修订针对实际失败有因果对应：原 contract 把后续专题放进所有版本 requiredSections，实际 v1 plan 因未分配两项后续内容被拒绝。新文把“阶段路线”和“各版都可展开的教学组织环节”放在开头，并要求逐项在第一阶段和后续阶段验证适用性。它未要求在首版教授未来技能，未把 gate 改成可忽略，也未删除课程目标。空 requiredSections 仅在确实没有全版本必需环节时允许，旧文已有同样条件，不是新增的绕过渠道。

示例为通用组织方式，不是周易主题、某个卦名、固定答案或指定目录。不擅自排除用户未排除方向、明确时间/负载单位及保持一致，回应实际候选中未经确认的取向收窄和周时数张力；它们仍需如实写推断来源，不能靠新指令把 AI 假设变成用户要求。

措辞解释边界：末句“阶段专题仅在 progression”应理解为不得把阶段专题当全版本必需栏目，不能理解为 competencyGoal、learningUnit 或其他合法范围字段禁止出现学科内容；全文开头“用户目标完整”提供了这一边界。方向限制也不要求把所有可能学派/方法都塞进课程，应形成适合零基础的候选路线并如实记录未确认假设。这两点属于产物检查重点，当前未构成必须修改后才能试跑的阻塞。

保存后检查仅 course-contract.system.guidance 改动，schema fragment/其他指导/原用户句及其 references 不变，draft 未启用。真实下一轮应保留前次失败证据，并核查：完整用户目标、首阶段范围、跨版本栏目分配、时间单位一致、来源真实性及真实 plan gate 结果。不得仅以门通过声称课程设计质量合格。

本审阅只写报告，未改产品源码、提示词文件、系统门或教材，未调用 AI。
