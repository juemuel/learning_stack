# 业务节点画布层级修正 — bounded UI brief

用户直接指出：现在节点变成技术执行节点，许多“质量门”与业务节点同级，难以理解。此前要求中间处理可见/可配置，不等于同级铺开。已有持续授权子代理审阅、自主推进直到可验收；本轮是已有流程展示层修正，无后端架构/调用改造、无需重复人工批准。

源码 C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack，HEAD04493fd3，app apps/learning-studio。正式4450已服务此source/dist，修改时不写live dist；D仅brief/证据/隔离build。只一个frontend owner，root不改产品。

目标：主画布展示易懂中文业务阶段（adaptive7：课程设计→课程大纲→活动规划→活动起草→教学编辑→题目复核〔按需〕→活动定稿；compat3：学习设计→课程大纲→版本创作）。内部25/13执行步骤完整保留但归入对应节点侧栏/展开区，不同级显示质量门、解析、选择器。业务分组是纯展示projection，不改变任何API/DTO/registry/executor/config/prompt或真实预算。活动定稿仅整理/局部检查试跑产物，不宣称发布、学习完成或semantic通过。

建议归属（所有步骤恰好1组、按真实执行顺序）：
adaptive 课程设计 ai:course-contract/decode/contract-materialize-and-gate；课程大纲 outline-input-transfer/ai:course-outline/decode/outline-check/version-select；活动规划 plan-context-transfer/ai:activity-plan/decode/plan-gate/slot-select；活动起草 activity-context-transfer/ai:activity-draft/decode/draft-diagnostics；教学编辑 ai:activity-editor/decode；题目复核 assessment-condition/ai:activity-assessment/decode/assessment-conservation；活动定稿 activity-normalize/activity-final-gate。
compat 学习设计 ai:learning-design/decode/learning-design-materialize；大纲 outline-input-transfer/ai:course-outline/decode/outline-check/version-select；版本创作 plan-context-transfer/ai:version-content/decode/compat-payload-and-gate。

实现重点：
1. 单独纯projection helper，不把业务group伪造服务stepId。选中、active内部step、错误内部step、interrupted cursor映射到业务组，真实失败/前置输入/按需跳过/进行中/成功聚合，内部有失败不能主节点显示成功；中断停止动画。全seed/混合seed保持未知前置来源。条件false的复核显示跳过而不是因condition执行成功冒称复核完成。
2. 中文业务card标题+一行作用+实际内部动作概况；主图不出现operationId/质量门/技术类型。业务连线有清楚执行流向，源组对应已发生真实交接；动画表示实际业务阶段运行，不编造新执行步或假百分比。若原activeEdge在组内，用组内processing状态/脉动表达；跨组业务流动画必须来源于真实run当前阶段/交接，详情仍可查看精确底层edge/transition。首阶段无假incomingedge。
3. 业务card点击侧栏标题为业务名。以折叠“内部处理与检查”呈现其成员（中文标签；技术ID可在高级详情），成员可选择已有配置/输入输出/轨迹。仍可改真实safeOps、预览/保存/启用；W1 partial/failed/interrupted detail GET、W2 nested warning保留，未知GET仍显式错误。点击业务failed/active优先选择真正failed/active内部步骤，不藏故障。
4. 起点下拉、phase/完整轨迹尽量用中文业务和内部动作名，不让用户靠ai: IDs理解。独立当前节点试跑保持1call；原URL/latestquery、async config working保护、immutable snapshot、custom context、sidebarresize/pan/zoom/follow/reduced-motion/mobile280px全保留。
5. TDD：新增/修改 meaningful聚合与UI测试，实际RED→focused web8files+新projection测试、typecheck、isolatedVitebuild D/progress/prompt-flow-business/isolated-web。后端/DTO/服务/真实AI/live dist/commit/fullsuite禁止。本轮不重跑已有全量。
6. ALL SOURCE STOP报告、实际red/green/typecheck/buildlog/hash；root独立审阅后录制真实步骤软件验收（7主节点，内部失败/skip映射、展开编辑、独立1call不重复、桌面/手机真实布局），安全4450接入并保留原课程/accepted config。

证据放 D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-business/，root先建目录。勿重新调度已完成后端/Task1/旧Task2，不新建代理。仅本轮展示修正。
