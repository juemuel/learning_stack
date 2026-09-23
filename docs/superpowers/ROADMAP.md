# Roadmap —— 跨切片阶段规划

状态：**维护中的活文档**（2026-09-23 初版）。登记跨切片的阶段安排与排期意向，方便
并行线程对齐后续安排；**不承载任何裁定**——裁定只落在 dated specs 与各切片 plan。

与相邻文档的分工：

- [backlog.md](./backlog.md)：已裁决、未排期事项池（进入实施前仍需设计包 + 审批）。
- [plans/](./plans/) + [progress/](./progress/)：在途切片的任务拆解与执行进度。
- [specs/](./specs/)：各切片已批准的设计规范（与本文冲突时以 specs 为准）。
- [apps/learning-studio/ARCHITECTURE.md](../../apps/learning-studio/ARCHITECTURE.md)：内容层级唯一口径。
- [apps/learning-studio/README.md](../../apps/learning-studio/README.md)：已固化的 MVP 基线描述。

## 当前进行中

**Eager Version Generation 切片**（[design](./specs/2026-09-24-eager-version-generation-design.md) ·
[plan](./plans/2026-09-24-eager-version-generation-plan.md) ·
[progress](./progress/2026-09-24-eager-version-generation-progress.md)）：
激活即冻结大纲 + 预生成 v1、完成后预生成下一版、学习页不再懒触发/轮询、存量补偿。
暂停点 = Task 2（冻结语义 + slice-sa 重写）/ Task 3（锁外调度）/ Task 4（学习页削减）/
Task 5（全量门禁 + 真实 provider）。

**Activity 教学页切片**：代码侧 Task 0–4 已完成（提交链 9325ff08…c51f39c9，暂停点①②
已关闭）；**真实 provider 收口验收仍待排期**（切片动了提示词，硬门槛——可与本切片
Task 5 真实验收合并一次执行，降低 provider 走查成本）。

## 阶段 1：Eager Version Generation（执行中）

1. **Task 0–1**：设计 spec/文档契约测试 + `VersionPrefetchScheduler`（幂等 key、
   双路径纪律：HTTP fail-fast 不变，预生成 persist-then-fail）。
2. **Task 2**：激活即冻结（`fineTune`/再激活/`generateOutlineFromContract` 三入口
   `SYLLABUS_LOCKED`；`locked` 改查 current；supersede S-A fork 条款）+ 锁外预生成 v1。
   → **暂停点**。
3. **Task 3**：`completeVersion` 后锁外 `afterVersionCompleted` 调度相邻下一版。→ **暂停点**。
4. **Task 4**：学习页删除懒生成与轮询；总览页逐版本状态 + not-started 手动自救入口。→ **暂停点**。
5. **Task 5**：启动补偿扫描 + 全链验收（slice-sa/sb/sd 时序重写回归）+ 全量门禁 +
   **真实 provider 验收**（含 Activity 切片遗留验收，一次走完）。→ **收口**。

## 阶段 2：S-F「学科布局与学习体验」设计（阶段 1 收口后启动，走完整设计包流程）

证据输入：[legacy 对比调研（2026-09-23）](./designs/2026-09-23-legacy-comparison.md)
（四轴差距 → 三层归因：渲染层 / schema 层 / 提示词层）。建议任务排序（风险升序）：

1. **渲染层先行**（纯 CSS/组件，零契约风险）：学习页卡片系统、kana 瓷砖栅格、语法卡
   标签化、双栏布局、课程页路线图仪表盘（统计卡 / 进度条 / 版本卡片栅格 / 每版一句话
   介绍——数据 API 已有）、全步预览地图、响应式 / 无障碍全断点（原 S-F 章程核心）。
2. **Schema 层**：vocabulary 加例句列、grammar 加接续 / 场景 / 易错点、dialogue 加译文列
   （可选字段、旧快照兼容，走注册表扩展设计）。
3. **提示词层最后**：教学微序列引导（故事开场 / 口诀式公式 / 判断表 / 教练语气）；
   强制真实 provider 验收门。

设计阶段需裁定：是否拆成两个切片（纯渲染一个、schema+提示词一个）；exam-prep /
narrative / code-lab 样本验收归入本阶段收尾。

## 阶段 3：待议池（登记不排期）

- **任务 D**（questions min(0) 纯阅读小课程）——已裁定延后，见 [backlog B-2](./backlog.md)。
- **S-E legacy adapter 改造**（旧课 grounding → 基于旧课创建新 AI 课程的升级路径）——
  有实际迁移需求时再立项。
- **固定仪式**：此后每次提示词 / 生成链改动，真实 provider 验收作为发布候选检查。
- 长期 parked：SQLite、多学习者、通知推送、联网检索（已驳回，重启需重新走 spec 修订）。

## 更新记录

- 2026-09-23：初版——阶段 1–3 + 待议池；legacy 对比调研归档为 S-F 证据输入；任务 D 延后登记 backlog B-2。
- 2026-09-24：Activity 切片代码侧收官（真实 provider 验收挂起）；当前批次切换为 Eager Version
  Generation（激活即冻结 + 预生成），supersede S-A fork 条款，S-F 顺延至该切片收口后。
