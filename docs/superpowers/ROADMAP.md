# Roadmap —— 跨切片阶段规划

状态：**维护中的活文档**（2026-09-23 初版；2026-12-20 重写，对齐 9 月下旬以来的实际落地情况）。
登记跨切片的阶段安排与排期意向，方便并行线程对齐后续安排；**不承载任何裁定**——裁定只落在
dated specs 与各切片 plan。

与相邻文档的分工：

- [backlog.md](./backlog.md)：已裁决、未排期事项池（进入实施前仍需设计包 + 审批）。
- [plans/](./plans/) + [progress/](./progress/)：在途切片的任务拆解与执行进度。
- [specs/](./specs/)：各切片已批准的设计规范（与本文冲突时以 specs 为准）。
- [apps/learning-studio/ARCHITECTURE.md](../../apps/learning-studio/ARCHITECTURE.md)：内容层级唯一口径。
- [apps/learning-studio/README.md](../../apps/learning-studio/README.md)：已固化的 MVP 基线描述。
- [2026-10-25 阶段收口与续作交接](./progress/2026-10-25-learning-studio-handoff.md)：10 月工作的收口状态、
  验证基线与恢复步骤。

## 当前进行中

**教学质量（待用户裁定）**。整课 / 整版的真实模型教学质量至今没有通过性结论；
[Activity 教学质量检查与修复闭环](./specs/2026-10-09-activity-quality-loop-design.md)
**待架构批准、未实现**。各批次的独立审阅结论一致指向「现有两次调用不能可靠落实检查义务」，
在裁定之前不继续以叠加提示词或无界重采样推进。证据与未收口批次见下文「教学质量：未收口事项」。

## 已落地（按时间；每项的结论以对应 progress / 证据文档为准）

### 2026-09 下旬：Eager Version Generation 与 Activity 教学页

- **Eager Version Generation**（[design](./specs/2026-09-24-eager-version-generation-design.md) ·
  [progress](./progress/2026-09-24-eager-version-generation-progress.md)，Task 0–5 全部 done）：
  激活即冻结大纲并预生成 v1、完成后锁外预生成紧邻下一版、学习页不再懒触发 / 轮询、总览页逐版本
  状态与手动自救入口、启动补偿扫描。只作用于 `version-snapshot` 运行模式；`adaptive-activity`
  模式不走版本预生成，由 `recoverAdaptiveRuntime` 负责启动恢复。
- **Activity 教学页**（[progress](./progress/2026-09-22-activity-teaching-page-progress.md)）：
  Activity 轨道、锚点题就地渲染、AI 增强判定（rule 兜底）、judgedBy 标注；真实 provider 收口验收
  2026-12-20 完成（范围与限制见该文档）。

### 2026-10：逐 Activity 自适应学习、提示词工作台与课程接入

- **逐 Activity 自适应学习 + AI 编辑器**（[progress](./progress/2026-10-08-adaptive-activity-learning-progress.md) ·
  [验收](./progress/2026-10-08-adaptive-activity-learning-acceptance.md)，10-08）：课程设计 → 大纲 →
  活动规划 → 逐 Activity 起草 / 编辑 / 定稿；随 `6d985575`（10-13）进入 master。正式运行时的 6 门
  已激活课程全部是 `adaptive-activity` 模式，整版（version-snapshot）路径此后只服务存量课程。
- **提示词工作台**（[progress](./progress/prompt-workbench/progress.md)，10-09 起）：画布、配置树与
  布局、记录库、归档、统一入口、普通用户课程试跑、学习预览、流程试跑（`6d985575`）；流式进度、
  流程取消与槽位目标（`68e8bb06`）。
- **课程接入**（[CFA](./progress/2026-10-09-cfa-course-integration.md) ·
  [术数](./progress/2026-10-09-metaphysics-course-integration.md) ·
  [已完成版本详情](./progress/2026-10-09-completed-version-details.md)，10-09）：CFA-Level1 以同一
  课程身份进入正式入口（十版本总览 → v2 逐 Activity），中华术数承接，已完成版本只读详情。
- **生成可靠性**（10-13）：`7c3ccb9b` 契约服务端盖章 + 学习单位粒度提示词规则；`0f49c0de` SSE
  流式以支撑长生成。

### 2026-10-25：学习体验三轮（[交接](./progress/2026-10-25-learning-studio-handoff.md)）

- 学习首页与误区档案（[round one](./progress/2026-10-25-learning-experience-round-one.md)）；原课程
  可见性与学习证据（[evidence](./progress/2026-10-25-learning-evidence.md)）；就地追问助教
  （[tutor](./progress/2026-10-25-contextual-tutor.md)）。随 `ba5f8b87` 进入 master。

### 2026-12-20：工作区收口

- 10 月以来未提交的工作按三层提交进入 master（`68e8bb06` / `ba5f8b87` / `26fa835f`）；仓库搬迁后的
  路径修复 `3fa9dfed`；Eager Task 5 与真实 provider 主链验收（过程中发现并修复的整版路径问题见
  Eager progress 的 2026-12-20 记录）。

## 教学质量：未收口事项

真实模型的教学质量只在**单 Activity 样本**上拿到过通过结论：逐 Activity 切片的两条走查路线
（iteration-7、iteration-18）、中华术数 v2 首活动（[run 4](./progress/metaphysics-course-integration/real-quality-review-run-4.md)，
七维 PASS）、工作台记录库的单期 PV/FV 活动。以下批次的真实内容审阅未通过——代码与流程审阅通过
不等于教学质量通过：

| 批次 | 证据 | 真实内容结论 |
|---|---|---|
| 生活化教学语言 | [comparison](./progress/lifelike-teaching-style/comparison.md) | 三份公共 demo 与 formal-cfa-01/02 整体 FAIL；未加载到正式服务 |
| 初稿 → 编辑闭环的检查义务 | [质量环设计](./specs/2026-10-09-activity-quality-loop-design.md) | formal02 拿到 draft 的 SCHEMA_FAILED 诊断后仍漏 completionRule，原因题仍变成定义识别 |
| 小活动规划与精简创作 | [acceptance-report](./progress/compact-activity-creation/acceptance-report.md) | 独立内容审阅 NOTPASS |
| 普通用户课程试跑 | [round-3-final-content-review](./progress/prompt-workbench-user-course/round-3-final-content-review.md) | 执行范围 PASS；最终内容 Quality NOTPASS（三轮后有界结束） |
| 周易试跑 | [round-1](./progress/prompt-workbench-zhouyi/round-1-content-review.md) · [round-2](./progress/prompt-workbench-zhouyi/round-2-content-review.md) | 全流程 PASS；教材内容 Quality NOTPASS |
| 工作台记录库其余候选 | [acceptance-report](./progress/workbench-library/acceptance-report.md) | 仅单期 PV/FV 活动通过并发布；其余候选教学 FAIL、未发布 |

质量环设计（普通数值 Activity 最多 5 次调用：初稿 + 编辑 → 至多 2 次独立审阅 → 1 次修复；
opt-in、fail-closed）是针对上述失败的下一架构方案，尚未批准。交接文档建议的近期动作：先查看
已保存的助教问答与实际学习反馈，再决定教学提示调整或补弱练习的范围。

## S-F「学科布局与学习体验」：顺延，未启动

证据输入：[legacy 对比调研（2026-09-23）](./designs/2026-09-23-legacy-comparison.md)
（四轴差距 → 三层归因：渲染层 / schema 层 / 提示词层）。原排期在 Eager 切片收口后启动；
Eager 已收口，但 10 月的工作重心转到了逐 Activity 学习与教学质量，本阶段没有启动，也未重新排期。
启动时仍走完整设计包流程，建议任务排序（风险升序）不变：

1. **渲染层先行**（纯 CSS/组件，零契约风险）：学习页卡片系统、kana 瓷砖栅格、语法卡
   标签化、双栏布局、课程页路线图仪表盘（统计卡 / 进度条 / 版本卡片栅格 / 每版一句话
   介绍——数据 API 已有）、全步预览地图、响应式 / 无障碍全断点（原 S-F 章程核心）。
2. **Schema 层**：vocabulary 加例句列、grammar 加接续 / 场景 / 易错点、dialogue 加译文列
   （可选字段、旧快照兼容，走注册表扩展设计）。
3. **提示词层最后**：教学微序列引导（故事开场 / 口诀式公式 / 判断表 / 教练语气）；
   强制真实 provider 验收门。

设计阶段需裁定：是否拆成两个切片（纯渲染一个、schema+提示词一个）；exam-prep /
narrative / code-lab 样本验收归入本阶段收尾。

## 待议池（登记不排期）

- **任务 D**（questions min(0) 纯阅读小课程）——已裁定延后，见 [backlog B-2](./backlog.md)。
- **S-E legacy adapter 改造**（旧课 grounding → 基于旧课创建新 AI 课程的升级路径）——
  有实际迁移需求时再立项。
- **整版路径的已知缺口**（2026-12-20 真实主链验收发现，未排期）：契约 `requiredSections` 语义未定义
  导致按主题名强制逐版覆盖；legacy shim 可创建永远无法生成版本的课；整版输出的题目全部
  `reviewable:false`，复习轨道在该路径上得不到复习项。明细见 Eager progress 的 2026-12-20 记录。
- **固定仪式**：此后每次提示词 / 生成链改动，真实 provider 验收作为发布候选检查。
- 长期 parked：SQLite、多学习者、通知推送、联网检索（已驳回，重启需重新走 spec 修订）。

## 更新记录

- 2026-09-23：初版——阶段 1–3 + 待议池；legacy 对比调研归档为 S-F 证据输入；任务 D 延后登记 backlog B-2。
- 2026-09-24：Activity 切片代码侧收官（真实 provider 验收挂起）；当前批次切换为 Eager Version
  Generation（激活即冻结 + 预生成），supersede S-A fork 条款，S-F 顺延至该切片收口后。
- 2026-12-20：重写——Eager Task 0–5 与 Activity 教学页（含真实验收）收口；补登 10 月以来的落地
  （逐 Activity 自适应学习、提示词工作台、课程接入、学习体验三轮）与 2026-12-20 收口提交；新增
  「教学质量：未收口事项」作为当前唯一在途事项；S-F 维持顺延并如实标注未启动。
