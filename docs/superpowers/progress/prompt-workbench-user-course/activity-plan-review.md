# Activity 与栏目/coverage 区分：追加提示词审阅

**PASS。** 可将所审段落追加到现有 activity-plan.system.guidance，保留原指导与冻结范围要求；不改 schema/gate，不手修已失败输出。

审阅文本 `activity-plan-adjustment.txt` SHA256：**C4704859F6169DB33C0D7B11241544F6D36E2F92A2B65361582DA0B82DE6CAC3**。

独立读取 `round-2-attempt-5`：flow **flow-f363e8a0-3b8f-43b0-8254-004e60339439** failed，**3 次调用、158.717 秒**。实际规划将引入/概念讲解/示范/练习/总结各做一个 slot，前四个虽然有 goal 文本，但 requiredCoverage 为空；两个顶层目标全部分配到最后总结槽。gate 因四个空覆盖数组准确拒绝。这不是“模型完全没写目标”，而是目标与可校验的覆盖分配没有建立。

现有 `src/modules/adaptive/adaptive-quality-gate.ts:77` 要求每个 slot 的 requiredCoverage 非空，`:78` 要求它属于顶层集合，`:80` 要求包含 blueprint.learningGoal，`:81` 要求顶层每项都有 slot 承接，`:82`–`:83` 要求必需栏目分配。新增文字明确这些分配责任，同时要求真实教授/检测的当前目标，不允许把未来能力假标为已覆盖，与 gate 及教学范围一致。

栏目不自动等于 Activity 的澄清合理：同一目标的多个栏目可以共同组成一个可学习活动，有不同目标时仍可拆分；文本不固定 slot 数量，也没有指定本课程目标或答案。原指导中的逐字保留在范围内的 progression purpose/expectedEvidence、blueprint.learningGoal、前后依赖、有限负载和版本边界仍必须保留，不能只为填非空数组增加随意目标。追加段没有要求删除这些约束。

“不能把所有目标只放在最后一个总结槽”针对本次前置学习槽空 coverage 的情形；它不否定原有最后教学槽承接全局 blueprint goal 的要求。两者可以同时满足：前面的真实教学活动各有自身覆盖，既有最后教学槽按原规则整合其范围内的目标，不另扩课程。

下次应核对每个 slot 的目标/coverage 是否相称，顶层集合与各槽分配是否一致，必备栏目是否真实分配且不扩大 blueprint。特别是仅生成首槽时，它应能作为一个有明确学习目标的活动阅读和练习，不能声称后续槽已完成。原失败、配置差异、新请求和冻结 hash 分别留证。

本审阅只读文本与失败记录并写报告；没有源码/配置修改、服务操作或 AI 调用。PASS 确认这段指导有界且合理，不保证模型下一次遵守或教学质量通过。
