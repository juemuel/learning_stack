# Learning Evidence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Implement continuously in the specified D workspace.

**Goal:** 首页保留旧课程可见性，并在完成章节提供有来源的学习证据。

**Architecture:** 扩展只读首页 DTO；用纯汇总函数将已验证快照绑定与存储 attempts 变为安全证据，两个运行模式共用。详情页以事实呈现结果。

**Tech Stack:** Existing TypeScript, React, Fastify, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-25-learning-evidence-design.md`

## Global Constraints

- 所有产品源码与包命令在 D 的 Learning Studio；data 只读，原 runtime/.env/快照保留。
- 读取不调度 AI、生成、判题或进度写入；不新增依赖和持久化格式。
- 证据不包含答案、评分规则、原始作答和私有会话字段；自评不计为客观答对。
- 只有核实 D 正式进程身份且相关 flow/job 全部 idle 才更新正式服务。

## Review Focus

- 目录独立失败及仅有旧课程的首页。
- 同 ID 课程去重与稳定原入口。
- 重复作答和相同题 ID 在不同来源中的统计。
- 历史记录未保存 attempts 时不能编造零错误或掌握结论。
- 损坏或串来源 attempts 不得进入成功证据。

### Task 1: Existing-course visibility

**Files:** learning-home-contracts/service、server/app、LearningHomePage；对应服务与页面 tests。

**Interfaces:** `LearningHomeDTO` 新增可选 `library`（安全课程摘要与 unavailable）及 `coursesUnavailable`，兼容旧响应。依赖可选 catalog.scan，在正式装配中注入。

- [x] 先写仅旧课程、同 ID 去重与单来源失败的回归并确认失败。
- [x] 实现只读聚合及首页原课程区域；运行对应回归至通过。

### Task 2: Completed learning evidence

**Files:** 新增 shared/learning-evidence-contracts、modules/learning/learning-evidence；扩展 api-contracts、learning-service、adaptive-learning-service、CompletedVersionDetailsPage、VersionLearningPage、styles；新增纯函数、两模式集成与页面回归。

**Interfaces:** `buildLearningEvidence(sources, attempts): LearningEvidenceSummary`，输入仅有可核对题源及结果，输出统计与脱敏明细；`CompletedVersionDetails.learningEvidence?` 为 summary 或 null。

- [x] 先写正确/订正/错误/自评/重复/来源不符与无历史作答回归并观察失败。
- [x] 复用同一汇总函数接入两种已完成内容路径，保持原校验和只读行为。
- [x] 页面先写回归，再实现统计、明细和下一步入口；运行类型与针对性回归。

### Task 3: Verification and real-service handoff

**Files:** README、设计、计划与 progress/2026-10-25-learning-evidence.md。

- [x] 独立审阅本轮差异，处理功能性问题。
- [x] 全量测试（沿用已验证的 4 worker、15000ms 预算）、typecheck、build。
- [x] 核实正式进程身份与全部 flow/job idle 后更新服务；浏览器核对真实旧课程和已完成章节，保存截图并保留正式入口。
- [x] 同步验收记录、限制与完成状态。
