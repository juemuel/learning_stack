# 小活动与精简创作请求实施计划

> 执行：inline executing-plans，方案与计划由子代理审阅；完成后独立代码审阅。用户已授权真实 AI 验证和持续推进。

**目标：** 普通周易需求得到可逐步学习的小活动，减少编辑请求重复上下文，保持完整教学要求、来源和真实质量记录。

**方案：** ../specs/2026-10-11-compact-activity-creation-design.md（方案复审 PASS）。现有编译器构建请求后，opt-in compact-v1 进行确定性转换。原始默认与 oracle 保持不变。

**环境：** 实际 C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio，Node D:/Dev/runtimes/node/current/node.exe。缺 Git 元数据，已备份 5 个既有文件；新增涉及文件先备份。代码/测试快照与 diff 保存在 D docs/superpowers/progress/compact-activity-creation；不覆盖 D 旧应用。不自动启用草稿至正式默认。

## Task 1：配置与纯请求适配器

- [x] 在 tests/prompts/compact-request-layout.test.ts 添加失败测试：旧布局 oracle、可选 flag 校验/hash、同数组去重、跨 system 保留、editor context 深度相等转换、原 system/选项完整保留、字段映射说明、非法 JSON/不一致回退、不修改输入。
- [x] 运行该测试，确认新增行为 FAIL（预期 flag 校验/适配器尚不存在）。
- [x] 修改 shared/prompt-contracts.ts 与 modules/prompts/prompt-bundle.ts，仅允许可选 compact-v1，缺省结构不变。
- [x] 新建 modules/prompts/compact-request-layout.ts 导出纯函数 compactPromptRequest(nodeId, request)。仅 draft 去重 outputRequirements.rules；仅 editor 可验证转换追加 system 映射说明，保留 context、originalInstructions、originalRequestOptions；其他节点原样。
- [x] prompt-compiler.ts 保留原编译逻辑，导出 wrapper 根据冻结 flag 调用适配器。输出实际 request 供现有 preview/trial/flow/生产共用，不新增调用。
- [x] 重跑新测试与 prompt-compiler、prompt-store，预期 PASS。配置保存回读需验证可选字段及 hash。

**接口：** PromptBundle.requestLayout?: "compact-v1"；compilePromptRequest 签名不变。未启用/回退请求 system/user 逐字不变。

## Task 2：网页配置回读与切换

- [x] tests/web 添加失败测试：客户端回读保留 flag；更多操作选择结构可产生 dirty、保存 payload 包含 flag；切回原始移除 flag；已有 flow 使用当前冻结 bundle。
- [x] 运行测试，预期新增行为 FAIL。
- [x] 修改 web/api/prompt-client.ts Zod optional flag；PromptWorkbenchPage.tsx signature 计入 flag，在高级配置增加“创作请求结构”原始兼容/精简去重 select，busy 禁用，切换清空旧 preview。
- [x] 跑 prompt-client 和工作台相关测试，预期 PASS；类型检查前后端，预期 PASS。

**接口：** 后端 Task 1 的可选字段不得被客户端剥除；dirty/保存/冻结使用相同 bundle。

## Task 3：工作指导与请求证据

- [x] 从已有真实运行冻结 bundle 派生工作草稿，启用 compact-v1。只修改 editable guidance；保留所有 schema/必要模板变量。
- [x] 规划强调首槽局部目标、多能力拆多个小活动、栏目不是活动、最终综合覆盖、不改冻结计划；起草/编辑分工保留生活场景、展开、正确性、独立判分与专业边界。
- [x] 用校验器验证工作 bundle，保存完整 JSON 与 hash；通过 workspace 草稿 API 以当前 revision 保存，不激活正式提示词。
- [x] 对历史真实 editor 请求转换，记录前后字节、context/原 system/选项等效核验与原请求留存路径；不把字节减少宣称为超时根因证据。

## Task 4：审阅与真实验收

- [x] 独立子代理审阅最终代码、测试、方案与计划；阻断项修复后测试，保存审阅记录。
- [x] 构建网页，确认服务无运行中流程后重启 4450（保留既有 240 秒进程 timeout，不增加上限），浏览器核验选择保存/回读。
- [x] 相同用户需求“我想学习周易，请从零基础开始教我”，使用已有真实通过的课程设计/大纲重新进行 AI 活动规划，再首活动起草、编辑、按需复核、定稿。不得手工拆计划替代 AI；按真实冻结输入保留请求/响应/耗时/失败。
- [x] 有界验证：一次完整采样；发现明确可修复提示词问题时至多一次新采样，外部服务持续超时则记录阻塞，不循环加 timeout。
- [x] 对首活动和末尾综合槽范围、教材连贯/生活气息、题目正确性、判分证据做内容审阅；最终 gate 与内容质量分别报告，未通过不伪称原 HTML 品质。
- [x] 保存 source/test 快照、diff、测试与真实运行报告，提供工作台对应运行入口供用户验收。

## Review Focus

非法 JSON、不一致 original/context 必须保持原结构；compact layout notice 不得使其他原要求失效；options 全部保留；无 flag baseline hash/oracle 不变；schema 不允许未知枚举/多余字段；客户端保存/冻结不丢 flag；指导不能与总覆盖/显式数量约束冲突；既有 Contract 路径适配保留。真实活动数与长度、耗时改善均属样本结果而非保证。

执行验证已完成；内容验收 NOTPASS，教学质量目标未完成。详见 progress/compact-activity-creation/acceptance-report.md。

