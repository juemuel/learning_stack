# 流程试跑实施计划独立审阅

日期：2026-10-09。设计已 PASS；计划：`docs/superpowers/plans/2026-10-09-prompt-flow-trial-plan.md`。核对源码基线 `1037c652`，本轮无产品变化、服务启动、外呼或 commit。

## 初审结论

**一处交付阻断需局部补齐，实现任务本身覆盖通过。** 不要求重写所有操作算法；Task1/Task2 实现者须同时读取完整 spec。

### P1：正式发布缺少匹配的服务端构建/更新

Task2 Step5 仅明确 `vite build --outDir .../isolated-web`；Root acceptance 的正式更新仅列 stop→merge index/assets→原脚本恢复。当前 `apps/learning-studio/package.json` 的 `start` 是 `node dist/server/server/main.js`，新 registry/service/routes/helper/默认 JSON 都需要编译后服务端产物。因此计划可能只部署新 UI，正式 4450 仍无 flow API。

最小修订：Root 明确执行隔离 `tsc -p tsconfig.server.json --outDir <isolated-server>`，验证新 `flow-transfers.json` 与静态 import 在非项目 cwd 可加载；以该隔离编译产物完成 HTTP smoke。待正式任务终态，停服后将匹配的 server build 与 web 成套更新，再用原 env/脚本恢复，保留旧 web hash assets。不得在运行中的 dist/server 上边编译边覆盖。完整测试一次与服务端/网页构建保存真实命令、exit code 和日志。

## 通过项

- 两个顺序任务合理：Task1 锁 shared DTO、registry、service/API 与 pure helpers，通过独立审阅后 Task2 消费。前端不会猜契约或以单节点 API 串假流程。
- 正式 helper 复用覆盖本次设计 B1；learning-design schema/外层检查/sourceLabels 回填、outline 守恒、one-shot payload、assessment/normalize 最小导出明确。完整 plan schema 与 validatePlan 投影调用正确。
- 真实行为验证充分：marker 串联、typed mapping 改下游请求、processing preview 同解释器、固定调用预算、坏草稿修复但最终门失败、守恒拒绝、独立 trial 回归。
- 冻结和耐久验证充分：await 期间改变输入/配置、同 key 并发/异体/provider 关闭、persist-before-call、原 raw/hash、interrupted 无恢复调用、fail-closed、后续不补样本均有任务落点。
- 前端覆盖未知提交同 key 原体确认、即时 submitting、只读恢复、run/step 迟到保护、断线停动画、真实 transition、处理配置编辑/预览/保存/启用、409 保留草稿与 frozen run 区分。
- 范围和隔离诚实：oneActivity 与 legacy 分支标识、independent seed、不伪证据、不写正式课程、录制 gateway 软件验收、真实模型质量另行授权；root 仅在终态安全更新正式服务。

## 非阻断执行提醒

1. Task1 HTTP tests 应覆盖全部新路由的真实 Fastify 请求，特别 restore/CAS、非法 step 所属关系、配置坏路径与未预约保证；不要用只调 service 的测试替代路由门。
2. default/example 各起点及全部 spec 最低测试仍以完整设计为准；计划不逐条重复不视为取消。Task1 report 列出适配回归实际文件和 DTO 全字段，Task2 report 锁 React 状态/计时清理证据。
3. 全量一次应针对源停写后的最终 range；若之后修复，以相关复测和明确源码版本说明收口，不能把修前日志表述为修后全量。

## 修订定点复核结论

**最终结论：PASS。P1 已关闭，可按计划进入 Task1 实施与独立源码门。**

Root acceptance 已明确最终源码停写后的全量测试一次、typecheck、web 隔离构建与 `tsc -p tsconfig.server.json --outDir .superpowers/prompt-flow-trial/isolated-server`。server 产物位于 app 内以解析既有 node_modules；从非项目 cwd 导入编译后的 buildServer，实际 HTTP 验证 flow-workspace/preview，并检查默认 JSON 随产物存在和可加载。终态停服窗口同步匹配 server build/default JSON 与 web；不在线覆盖编译。

同时纠正初审对当前正式启动方式的推断：package `start` 确实读取 dist/server，但 root 确认当前 4450 使用 `pnpm exec tsx scripts/start-cfa-learning.ts ... 4450` 读取源码。修订计划已明确恢复原 env/原脚本及验证新 API，并同步 dist/server 保证后续 package start 的一致性。初审“当前4450可能仍是旧API”的风险是基于 package start 的条件推断，不是已观测的正式服务事实。

其余初审通过项未退回；无新增阻断。本 PASS 是计划可实施性判断，不宣称实现或测试已完成。
