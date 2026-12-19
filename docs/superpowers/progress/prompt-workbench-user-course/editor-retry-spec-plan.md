# 从实际链路准备教学编辑重跑

用户始终只输入一句课程需求。首次全链路失败后，不应要求用户写复杂 JSON 或反复生成已通过的课程设计。增加一个有界网页动作，复用本次实际教学编辑输入，准备从教学编辑起点的新试跑；原记录保持原样。此按钮只准备输入，用户再点现有运行按钮，仍通过原后端执行编辑→条件复核→最终检查。

范围仅 adaptive-activity 流程且终态 succeeded/failed、存在本次已执行 activity-editor 成员、无正在提交/unknown/读取中断时。页面按钮“从本次教学编辑继续试跑”。一次 GET 实际 editor 步骤 detail；检查 flowId/stepId/record.stepId 与请求身份一致，input 含原请求和草稿；失败不覆盖起始设置，不 POST、不用示例回退。

准备成功时将现有 flowKind/startNodeId/contextSource/contextText 设置为 adaptive/activity-editor/custom/实际 detail.input JSON；显性显示来自原 flow 的实际输入、仅重跑后半段、前置阶段为沿用输入并非本次新调用。高级 JSON 保持折叠，用户不手工填入。沿用来源 continuationMode，关闭额外手写 seedHistory 覆盖（文字保留）；原请求中的实际 history/evidence 完整保留，避免当前高级输入残留覆盖来源。working 提示词和处理配置仍由原提交冻结，新 working 只作用于本次实际执行的下游节点（包括条件成立时的 assessment），不改原请求；新的 POST、幂等未知提交恢复、预览失效和原历史流身份处理沿用现有逻辑。GET途中切换/新运行/卸载/较晚响应必须拒绝覆盖新输入。不会修历史输出/改质量门/自动调用 AI。

实现：仅 PromptFlowRunPanel 及必要展示样式、相关 web 测试；不新增后端/依赖。先意义明确 RED：成功装填实际输入/无POST、身份错/读取错不覆盖、GET迟到不污染新选择、非适用状态禁用、起点及来源准确提示。最小实现→相关回归/typecheck/隔离 web-retry 构建→停写hash独立源码审阅→无活跃生成后发布重启→浏览器从第三轮真实失败准备，使用最新实验编辑提示词运行到最终检查并保留实据。

本次后半段修复单独记为 round-3-repair，不伪称第三轮从头成功，也不据结构PASS宣称教学质量合格；两轮普通用户全链路已完整留证，第三轮首试失败保留。最终必须可查看修复来源与所有阶段的具体结果。
