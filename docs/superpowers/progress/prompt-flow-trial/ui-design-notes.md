# 流程试跑 UI 设计备忘

基线：1037c652；2026-10-09。本轮仅只读调查，未改产品、启动服务、外呼或修改运行数据。

## 最小可验收结构

现有无限画布与可调宽侧栏保留；顶部增加可折叠“流程试跑”控制条，独立单节点试跑仍在节点的“上下文与效果”分区中，不将它偷偷升级成完整流程。

控制条建议包含：

- 起点：从课程设计开始，或后端支持的固定某节点起点。选择来自服务端 workflow registry，不能任意添加流程/连线。
- 路径：逐 Activity / 整版内容 / 必要兼容入口（只显示实际允许选项）；契约已批准与旧链等条件从实际起始上下文判断，不让浏览器假装完成批准。
- 演示输入：seed 文本，以及实际必要的 version/slot 参数。固定原创 example 与 custom JSON 明确区分；从中途开始必须说明前置结构来自示例或用户提供，并按节点结构验证。
- 冻结配置：明确本次运行使用 working 内容或 saved/active revision，展示 profile/bundle hash。启动后编辑只影响下一次试跑，当前 flow snapshot 不漂移。
- 显式“运行流程试跑”按钮，运行时展示真实当前阶段、等待耗时和服务器声明的预算（只有 DTO 提供才能展示最多调用数）。不在 UI 自算百分比或预计剩余。

画布主体旁或底部可折叠“本次流程步骤”轨道，显示服务器真实 step 顺序：AI 调用、结构处理、条件检查/跳过。当前项突出；完成、失败、跳过采用不同状态。步骤标题附种类；条件跳过必须有具体 reason，不能画成实际执行成功。中间处理也是可点节点/步骤，显示可检查的输入输出结构。

侧栏分区建议为“配置与规则”“输入 / 输出”“运行记录”。AI 节点继续复用已有片段编辑；处理中间节点显示受限 safeOps JSON、支持字段与只读保护边界，显式保存验证，不能提供任意 JS、表达式执行、路径/URL/模型配置。处理结果来自服务器，不在浏览器重算成所谓真实产物。只读大 schema 折叠，当前状态与实际产物优先展示。

## 现有扩展点

| 现有实现 | 可复用 | 需要的最小扩展 |
| --- | --- | --- |
| PromptWorkbenchPage | working/draft/active、预览竞态保护、上下文输入、query param 回看、只读保护段 | 独立 flow session 状态与 frozen snapshot 展示；flowId URL 回看；流程启动与读取不能复用单节点 startTrial 的隐式语义 |
| PromptFlowCanvas | pan/anchor zoom/fit/keyboard、SVG edges、node badge | 当前 id/positions 固定 PromptNodeId 九节点；若增加 processing 节点，需新的受控 visual-node 描述与布局，不能把 process id 塞进 PromptNodeId 或伪装 AI 节点 |
| PromptTrialProgress | 状态变化 live、每秒时钟非 live、权威终态 duration | 复用显示真实 active flow step 的状态；支持处理中/条件跳过这些后端实际状态，不发明阶段 |
| PromptSidebarResizeHandle | pointer/keyboard resize、viewport clamp、焦点恢复 | 保留；新增节点类型仍使用同一侧栏外壳，切 step 不丢草稿和调宽 |
| PromptClient / contracts | typed request、运行体 shape 验证、错误映射 | backend 先锁定 flow registry / startFlow / getFlow / processing-config DTO，前端严格校验新 DTO，不让旧单节点响应误判为 flow |

建议服务端返回固定 workflow registry（节点种类、输入输出说明、safeOps 可编辑边界、实际关系），浏览器只决定视觉坐标。为了避免破坏现有九节点创作视图，可以为“流程试跑”使用显式固定 workflow 图层；原 prompt graph 与 AI 提示词编辑身份保持不变。

## operation 映射必须明确

- AI nodeId 是配置身份，stepId/operationId 是本次执行身份。同一个 activity-draft/editor 可能在多个 slot 执行；不能仅按 nodeId 覆盖多个阶段记录。
- canvas 动态来自服务器当前 activeStepId，选中哪个节点不能改变运行高亮。节点聚合显示本次最近/当前执行，点击具体轨道 step 才查看对应输入输出，不让旧 slot 原文冒充新 slot。
- edge 动画只在服务器明确进入那条实际 transition 时开启，条件跳过使用静态虚线/跳过标识。已有 accepted 成果不得制造“正在传输”动画。不能根据浏览器 setTimeout 假走到下一节点。
- workflow edgeId 与 step transition 可重复执行；应有稳定 edge identity 与 from/to execution id 或等价字段，保证动画与具体运行可关联。暂停/GET 失联时停止 active 动画，显式“状态待确认”。
- processing 配置需独立版本/hash或纳入统一冻结 bundle；UI 不应只显示 prompt snapshot，却静默热读新的 processing 配置。此次安全配置的输入/output validation 同时需明确来自服务器。

## 异步可靠性与验收风险

1. POST await 立即显示本次 submitting 并清除上一 flow 输出，禁止双击。未知提交结果保留相同 clientRequestId 和原 payload，仅显式确认；不要重跑整条流程或使用新 key 试探。
2. URL `flowId` 刷新只 GET 回看/继续查询，绝不自动启动、重跑、批准契约或答题。原 trialId 与 flowId 不能同时让两个 poller抢当前运行显示；明确用户所看的执行模式。
3. flow GET 的 request generation 与已选运行 id 均校验，旧 flow 的迟到响应不能替换新 flow；前端已经修过单节点 preview 跨节点竞态，需对流程选 step 的 artifact 请求复用同类保护。
4. polling 在离开页面/换 flow 时清理；GET 中断显示待确认并安全 GET 重读。成功重连不抢节点选择、焦点或滚动，不重新触发 AI。
5. frozen snapshot 显示与新编辑 working 区分；不能自动启用试跑配置、把演示处理/输出写入正式 course/plan/activity/answers/progress。
6. 每步失败保留已完成上游的真实产物与 provenance；下游显示未执行，不手补示例继续。格式通过不等教学验收；流程成功仅说明指定隔离流程完成。
7. queued/running 进程中断的恢复语义应由后端明确（重启失败或持久续接）；浏览器只显示事实，不能承诺会自动续跑。
8. reduced-motion 禁 edge/node animation；live region 仅播阶段变化，不能每秒播等待时间。390px 仍以画布为主体，控制条/轨道可折叠，侧栏覆盖可关，不出现全页横溢。

最低测试覆盖：独立单节点试跑原有调用数不变；流程显式一次启动、传 frozen snapshot；deferred POST 即时状态；真实 step/edge 映射与 conditional skip；processing safeOps JSON validation 和 actual input/output；多个 slot 的同 node 不串记录；unknown key复用；GET失联重读/刷新flowId零POST；配置编辑不改变运行；不持久化正式课程；换 step/关栏保持草稿与宽度；桌面/手机和 reduced motion。

下一步：待后端 spec/DTO 与计划独立审阅通过后，按以上小步扩展前端。不在本轮实现产品。
