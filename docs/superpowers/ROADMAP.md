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

**Activity 教学页切片**（[design](./specs/2026-09-22-activity-teaching-page-design.md) ·
[plan](./plans/2026-09-22-activity-teaching-page-plan.md) ·
[progress](./progress/2026-09-22-activity-teaching-page-progress.md)）：
Task 0–2 已完成、暂停点①已关闭（2026-09-23 实测验收）；**Task 3（AI 增强判定，
暂停点②）与 Task 4（judgedBy 标注 + 提示词引导 + 收尾，暂停点③）待执行**。

## 阶段 1：收口 Activity 教学页切片（下一步）

1. **Task 3**：`answer-judge.ts`（触发条件 = mainline short-answer + rule 判错才外呼）；
   `submitAttempt` 重构为锁外判定 / 锁内落盘（含锁内重读重验，design §6.2 评审修订）；
   `languageStyle` 写入快照 manifest（design §13.6 评审倾向）。
   → **暂停点②**：降级 / 隐私 / 锁语义三项复核后继续。
2. **Task 4**：前端 `judgedBy` 判定来源标注 + SYSTEM_PROMPT 补 aiEnhanceFeedback 使用
   引导 + 提示词契约测试更新 + 文档收尾。→ **暂停点③**：全量回归。
3. **收口**：`pnpm test/typecheck/build` + **真实 provider 验收**（主链 6 场景含复习；
   本切片动了提示词，按 2026-09-15 教训必须真实验证）→ 验收记录进 README、关闭
   progress、Task D 延后已登记 [backlog B-2](./backlog.md)。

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

- 2026-09-23：初版——阶段 1–3 + 待议池；legacy 对比调研归档为 S-F 证据输入；
  任务 D 延后登记 backlog B-2。
