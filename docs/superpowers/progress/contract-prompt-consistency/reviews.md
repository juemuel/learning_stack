# 独立审阅记录

## 设计与计划

review_compact_design：PASS。范围仅工作草稿课程设计 guidance；不得猜测映射 intent，不得删除 low 假设或提升置信度，不覆盖原始失败；保存遵守 revision 并发保护。本次成功不能宣称稳定性或教学质量通过。

## 第一候选

review_compact_code：PASS。只改变 course-contract.system.guidance；合法实际 Contract 路径和 low 同 key 暴露要求均与实际校验一致。时间示例是条件示例，不强制套主题或时间值。独立重放原始失败，仍正确拒绝两项错误。

候选 hash：7110f9be960116b008767bbaf733758f470689220a6a44ed82b14304badc2fbd。

## 真实第一样本及第二候选

第一真实新运行 flow-b0872f24-6763-4a82-8f6a-accb6054918e：97.268 秒，1 次 AI 调用；同名 low 项已暴露 needs-confirmation，未再输出 intent.subject；新的 schema 错误为 evidence.2.source = project-default，不属于 evidence 允许枚举。未对原文做来源转换。

依据该实际错误，将两组来源分开解释，增加自行选择教学策略的 ai-inferred 来源说明。保留未知事实，不允许伪造 seed/reference。

review_compact_code 第二次：PASS。仅同一 guidance 改变，两组来源枚举与实际 schema 完全一致；未固定主题，未覆盖实际失败响应。

第二候选 hash：1cff32a8f5bdf3722711817c96f8ea3d0bcbe2d2c4169e2d547d7b87fa350a47。

第二真实运行：flow-e53a678b-ed3c-4917-b32a-e8dc25354dde，结果见同名目录 run.json 及最终报告。

## 第二次真实课程设计独立验收

review_compact_code：本次故障阶段 PASS。独立重放确认两条 low 假设 study_time、learning_preference 均有同 key 的 needs-confirmation；5 条 evidence 来源枚举合法，全部路径实际存在，无需路径修正。留存 raw 与运行原始响应文件逐字一致，response hash 验证通过，decoded 与原始 JSON 一致。再次执行 materialize 与质量门得到 ok:true，无错误。此结论仅限本次课程设计阶段，不代表生成稳定性或后续教学质量。

## 后续活动规划协议问题与延续

flow-e53a678b-ed3c-4917-b32a-e8dc25354dde 的课程设计与大纲通过，activity-plan 在102.025秒后返回计划，因 blueprint.learningGoal 末尾的“。”被省略而发生 missing blueprint goal coverage。该失败保留，不对输出做手写修补。

新增 activity-plan.system.guidance 说明：coverage 是原文联接键，须复制完整原文及标点；标题及局部 goal 仍可自然表达。未变更 gate。新 hash b6d27a21da7133533aa9dad0ee233834fc541f02bd1a8d6305be21d22bc5b894。

review_compact_design：PASS。确认仅该 guidance 增补，脚本复用真实成功的 PlanContext，从活动规划开始，遵守 revision 并发保护，保留失败，无手写 plan 或隐藏重试。结果不能代替活动范围与内容质量验收。

延续运行 flow-87e799ef-15c2-4efa-a73d-30e703588dab，前置节点明确标为显式 seed，不伪装本次 AI 上游调用。

## 定稿阶段的实际错误与误报

上述续跑规划通过，编辑在166.439秒后返回；定稿拒绝 required self-check 及正文排除项提及。原始 summary 的实际措辞为“本内容仅为教育目的，不构成投资建议，请勿用于实盘交易。”，属于禁止用途声明。这里区别于肯定教程，不改教材原文。

review_path_adapter 审阅修订设计及实现 PASS。明确只在 prose/summary 独立字符串中处理三种完整独立禁止用途短句；标题与其他字段不豁免；引号、引用、所列字面反转、肯定教程仍保持拒绝，不跨字段。该规则不声称承担完整自然语言语义审查。

TDD：原实现15项中6项预期失败，修复后15项通过；34个相关文件472项回归通过；服务端tsc通过。真实未修改 fixture 的必做自检仍拒绝。source前后备份在本目录。

review_compact_code 编辑提示词审阅 PASS：仅 activity-editor.system.guidance 新增按 questionId → actual type 核对 required 的要求，不删自检、不假改客观题类型；保留准确边界声明。续跑使用实际被拒绝 edited payload 与当时真实 originalRequest，未手工修改 payload。

最终编辑候选 hash：3c88ef4841d38cbaf5086831e4d22ff7684a9bfd23538503edb87eac0045233c。

修复验证后，精确重启4450开发服务，启动进程18532；无运行中的流程。未修改.env，240秒超时仅该进程继承。

最终真实编辑续跑 flow-da243e40-aecd-4eae-9684-2b27f8debb5a；预览和调用预算均1次AI，无隐藏重试。

review_compact_code 最终独立验收 PASS：请求与冻结配置重新编译结果一致，request/response hash 验证通过；raw、实际原始文件、解析最终教材一致。self-check q3保留且required:false，“请勿用于实盘交易”保留。实际context/output重放validateActivity通过，结构与确定性passed，semantic仍not-run。此结论不代表教学质量达到原HTML。
