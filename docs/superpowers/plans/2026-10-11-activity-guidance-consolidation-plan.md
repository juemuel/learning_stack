# 现有创作指导整理实施计划

方案：../specs/2026-10-11-activity-guidance-consolidation-design.md，子代理 PASS。

范围：仅在 D docs/superpowers/progress/compact-activity-creation 生成新工作配置，不改应用源码、正式默认、schema、字段或流程。按原授权无需人工重复确认；计划及最终配置子代理审阅后才调用真实 AI。

- [x] 从第二次真实冻结 refined-working-bundle.json 派生 consolidated-working-bundle.json。
- [x] 保留 activity-plan guidance、全部其他 texts；只整体替换 activity-draft.system、activity-editor.system、activity-draft.user01/07/08 的 .guidance。保留原文本全部必须 fragment 变量。
- [x] 对照方案义务矩阵核对：当前局部目标/完整教学/真实证据/新情境与跨题独立性/解释与操作能力/唯一判分/正确反馈与错误提示/来源与专业边界/数值条件/符号范围/ID引用。数值 user04/05/06/09、身份 user02、覆盖 user03、证据 user10/11 原文不变。
- [x] validatePromptBundle/createPromptSnapshot 验证；比对所有 schema 逐字不变，精确记录五处 text diff 与 hash。不使用机械子串删除或编辑模型产物。
- [x] 子代理审阅计划和最终配置及义务映射，PASS 后以当前 expectedDraftRevisionId 保存（若草稿已被用户改动则保留其编辑，仅用独立配置运行），不激活正式默认。
- [x] 同一真实上游 PlanContext 重新运行一次 AI 规划→起草→编辑→按需复核→最终 gate，240 秒上限不增加；保存 actual requests/raw/outputs/hash/耗时。
- [x] 独立内容审阅与原 HTML 组织/语言风格对照；结构状态和内容状态分开报告。该实验失败后不循环外呼，不伪造成功，汇报剩余指令遵从/模型质量限制与已完成系统能力。
- [x] 更新进度/验收报告，浏览器展示真实记录，提供两组历史与最新入口。

接口：PromptBundle schema/compile 请求结构沿用上一轮，requestLayout compact-v1；只有可编辑 prose 改变，hash 和冻结自动区分配置。无新增 AI 节点。

预期验证：配置校验 PASS；全部非目标文本 unchanged；protected schema/fragment vars unchanged；真实结果未知，内容验收不预设 PASS。

执行验证已完成；内容验收 NOTPASS，教学质量目标未完成。详见 progress/compact-activity-creation/acceptance-report.md。

