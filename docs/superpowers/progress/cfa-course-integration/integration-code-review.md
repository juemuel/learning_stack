# CFA-Level1 正式接入独立代码审阅

日期：2026-10-09（Asia/Shanghai）。审阅者：独立子代理 cfa_integration_audit。

代码门：**Yes，通过；当前无阻断问题。** 审阅最终源码提交 `5b076564`，包含 UI 提交 `df78c66b`、`ef0b9ec1`、`af8857d0`。本门确认实施满足已批准设计与计划的代码边界；实际模型成功及浏览器验收由后续真实运行证据单独确认。

## 范围与确认

- 身份复用 catalog 路径推导的 `cfa--level-1`；不使用旧文档 `@cfa-level-1` 或实验课程随机 ID。导入原元数据十个版本的 ID、顺序、标题和目标，并承接主题及 knowledgeTags 范围。没有把 TVM→复利两步当作完整 Quantitative Methods。
- `legacy-adaptive-import.ts` 使用全新 sibling 暂存 runtime，通过正常 `approveContract` 与 `activate` 事务提交契约和大纲。离线依赖的 generator/contractGenerator 为 null，adaptiveActivation/versionPrefetch 未装配，因此不调用模型、不预生成已完成 v1。
- 完成进度绑定实际激活返回的 syllabusRevisionId；仅源状态明确 completed 且带有效 completedAt 才写完成事实。原 v2 currentStep 不导入为 Activity 证据、掌握或 AI 快照。原 data 文件仅读取；失败暂存未发布。
- 暂存包完整验证后原子 rename 发布。既有 runtime 仅完整匹配来源 SHA-256、报告和有效包时只读重放；不覆盖，正常后续学习进度原文保持。重放核验大纲实际内容哈希、契约内容哈希、course/pointer/manifest 身份、激活 started/completed 事件与结果、源完成时间；允许后续真实版本完成记录。
- 同 ID 的目录只显示原课程标题的一张卡，入口进入版本总览。详情优先已激活系统状态，展示全部版本及顺序锁定，同时保留原 HTML 学习/总结/进度入口。导入完成且无 AI snapshot 的 v1 不误链不存在的生成学习页。没有系统大纲时保留旧课程页。
- 状态读取失败明确提示不可读，不显示“全部完成”、不使用旧状态冒充系统状态；已读取的旧 HTML 入口继续可访问。adaptive-activity 与 version-snapshot 文案按实际大纲 runtimeMode 分流，保留旧模式行为。
- `start-cfa-learning.ts` 启动前验证完整导入，原 .env 只加载进当前进程，配置校验拒绝无真实 provider 和任何 fake 生成/判断选择器；监听本地独立端口。脚本不重激活课程、不自动创建 v1。v2 后续由既有正常学习 start/Activity 链推进。

## 审阅发现与闭合

1. 初版导入重放只读 schema，不能识别合法结构但内容被改的 scope，也未完整验证激活事件绑定。已补实际内容 SHA-256、指针/课程/manifest/事件及结果核验，并覆盖 scope、pointer、course、event 合法结构篡改拒绝测试。
2. 初版系统状态错误会隐藏旧 HTML。`ef0b9ec1` 已保留只读资料链接，同时明确错误且不显示旧完成状态。
3. 初版所有 AI 课程总览都描述逐 Activity，影响原 version-snapshot 模式。`af8857d0` 已按 ActivatedSyllabusDTO.runtimeMode 分流。

## 验证依据

独立审阅实际源码、差异与测试断言，并读取 root 保存的执行日志；本审阅者未重复运行测试、构建或模型调用。

- `focused-tests.txt`：四个文件、52 项测试通过，3.32 秒，包括 syllabus-service 原事务测试、导入及两个 UI 文件。
- `typecheck.txt`：应用及 server TypeScript 检查通过。
- `scripts-typecheck.txt`：root 报告两个新增 CLI 独立 TypeScript 检查退出码 0；日志无诊断。
- `build.txt`：前端 141 modules 构建及 server 编译通过；JS `index-B9uSlaYk.js`、CSS `index-Dx9eTDfc.css`。
- 核验的导入测试包含十版/来源不变、后续完成进度字节不变重放、既有不完整目标拒绝、源变化/坏包拒绝、非法时间/身份拒绝、四类合法结构篡改、进度持久化失败未发布、真实配置与 fake 拒绝。

当前源码工作区无未提交产品修改。代码门通过不代表未来每次 AI 内容都自动达到原 HTML；正式 v2 计划与首 Activity 的真实生成和实际页面仍须 root 按计划完成。

## 页面与启动说明追加审阅

`6999721c` 追加代码门 Yes：目录用同一 `aiOnlyRows` 集合判断显示并渲染，只含同 ID 导入课程时不出现空 AI 课程分组；页脚改为课程→版本总览及旧 HTML/系统学习内容的实际入口说明，不改变生成行为。实现者报告两 UI 文件 14 项通过；本审阅者只读检查差异。

正式服务启动的既有 `AdaptiveGenerationService.startupRecovery` 会调用 `earliestIdentity`，按匹配 syllabusRevisionId 的完成进度选择最早未完成版本，并正常预分配、生成其计划和首活动。本次 v1 来源完成，故启动即可选择 v2；调用来源不是课程目录 GET，也无需新的用户点击。启动脚本 stdout 改为 `existingStartupRecoverySchedulesCurrentVersion:true` 符合实际代码。离线导入关闭调度的目的，是完整大纲与完成进度核验发布后再启动真实服务，不是改变既有恢复或预生成架构。

最终 `c74f2fa45983eb50848bee3c36c0f3603e217fbd` 启动说明修订门 Yes。root 在最终源码重新运行相关 52 项测试、应用及两 CLI 类型检查、前后端构建均通过；不修改调度行为。真实计划、首活动及页面独立总门已在 `first-activity-review.md` 追加为 Yes；原始九文件字节核验改变数零，三调用三响应、零超时、重启新增调用零。后续活动尚未生成，未来每次语义质量仍按实际内容判断。
