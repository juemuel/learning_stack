# Contract 来源枚举：追加提示词审阅

**PASS。** 追加段准确区分 assumptions/evidence 两组来源枚举，可用于未启用试验草稿；不需要修改 schema 或失败响应。

所审 `contract-source-adjustment.txt` SHA256：**9CDFD6159ECAC6EE6FA3BA5341DE07A1BC252CFB4594FE618FF42B4CF6B3F5FF**。

独立核对 `round-2-attempt-4`：flow **flow-d2680954-d148-43ae-b5c0-bd4c62504ab5** failed，**1 次调用、82.100 秒**。实际 raw 的 evidence[2] 指向 interactionPolicy.attemptBeforeFeedback，source=project-default，note 只引用一般主动学习原则。该条不能据此当作已有项目默认的证据。

实际 `src/modules/syllabus/syllabus-schema.ts:147` 允许 assumptions.source 为 ai-inferred/project-default/user-reference/legacy-data；`:154` 将 evidence.source 限为 seed/reference/legacy-data/ai-inferred。因此追加内容与代码一致，明确禁止把 project-default 复制到 evidence，且要求没有输入支持的教学判断标为 ai-inferred，不造用户或项目依据。没有改变规则内容、删除证据或为过校验伪造来源。

本次 raw 的 requiredSections 已变为引入与目标、知识讲解、示范与模板、实践练习、反馈与总结，说明这一样本的栏目表达已趋向教学组织方式。但运行在契约 schema 阶段失败，尚无规划结果，不能据此宣称此前 plan 分配问题已稳定修复。

原 guidance 已有正确枚举；本次是增加易混字段的定向核对提示，不是修订协议。模型仍可能不遵守，因此 PASS 仅确认提示词合理且有界，不保证下次成功。继续保留失败 raw、调用数与旧 hash；新实验草稿及运行另记身份，正式 active 不启用，不能对旧响应人工改值后冒称原生成通过。

本审阅只读证据/schema并写本报告，未修改源码、配置、响应，未运行服务或 AI。
