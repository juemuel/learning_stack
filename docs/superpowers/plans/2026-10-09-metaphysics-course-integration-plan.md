# 中华术数课程承接 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在 4450 同一课程保留12版路线和v1历史完成，从v2真实生成首Activity并按旧HTML教学结构验收。
**Architecture:** 有界扩展既有离线导入模块，以课程级独立报告承接共享runtime；正常批准/激活事务，无离线AI。领域配置及生成提示词区分计算课与符号概念课，不改变冻结身份、评分或完成规则。
**Tech Stack:** TypeScript、现有文件Store/SyllabusService、Vitest、真实AI provider、现有浏览器。
**Spec:** D:/proj/learning_stack/docs/superpowers/specs/2026-10-09-metaphysics-course-integration-design.md

## Global Constraints
- 身份 chinese-metaphysics，完整v1..v12标题目标来自原JSON；原data只读，已记录v1 completedAt=2026-06-17，原mastery仅历史来源。
- 正式runtime D:/proj/learning_stack/.learning-studio/cfa-adaptive，服务4450；保留所有其他课程、global CFA import报告；禁止fake及手写替代真实AI。
- 执行在现有 codex/adaptive-activity-learning worktree；文档与证据保存D项目docs/superpowers对应目录。
- 停服务后执行共享runtime导入，只有本课程新路径和正常追加事件允许变化；复放不写进度，部分冲突拒绝。
- 不提交用户实际作答，不修改已发布正文；真实首活动不等于全版本完成或全课程质量达标。

## Task 1 共享导入和术数配置
- [x] 在 tests/syllabus 增加失败回归：已有CFA+新课程保存不变、mastered日期完成、12版标题目标、正常事务事件前缀保留、createCourse冲突、同课程残留/部分失败拒绝、只读复放。
- [x] 扩展 legacy-adaptive-import.ts 或新增聚焦 helper/script：额外课程独立report legacy-imports/chinese-metaphysics.json，调用标准service，导入无生成调度；保留原只接受新runtime功能及全局CFA报告验证。
- [x] 域配置聚焦独立module：按原learningBoundary保留非绝对化、符号学习、虚构例子和隐私；携带有路径/哈希的v1旧总结背景，明确非新作答。旧mastery/recall来源原文留报告，不覆盖新系统能力事实。
- [x] 跑新导入测试+原11导入测试及相关syllabus/service；独立代码审阅后提交。

## Task 2 适合概念课的逐Activity生成
- [x] 先写失败测试：概念/符号课不强制金融公式/参数单位；计算课原数值代入、独立迁移、指数和误区规则仍在；冻结原上下文、题型映射、无作答时未知掌握、editor一致。
- [x] 修改 ai-adaptive-generator.ts 的通用教学要求：数值规则条件化，非数值采用结构/关系表和逐步解释、可操作分类或编码实验；不只写标签，不改现有payload与规则评分。
- [x] 跑相关provider/editor/generation回归、类型、构建；独立审阅后提交。

## Task 3 真实承接与质量验收
- [x] 源7文件及runtime其他课程/全局报告哈希基线留证；确认无运行任务后停4450。
- [x] CLI离线导入+验证；恢复原真实配置4450，自动恢复只选v2，保存真实plan/draft/final及失败诊断，至首Activity发布（发布不代表语义验收；全部失败留证）。
- [x] 独立审阅实际plan完整范围、首Activity教学结构和所有答案/歧义/领域事实；必要的干支历法规则用公开权威资料核对，来源留证；原v2不存在只比跨主题教学质量。
- [x] 桌面与窄屏核对一张卡/完整路线/v1完成/v2可学/v3锁定/原HTML可访问、首步检查点正常；正文与原始final一致，未替用户提交答案。
- [x] 质量表每个实际适用维度>=2且无明显内容或评分错误；未通过则明确记录并走正常未发布重试或修订流程，不能强行放行/修改不可变快照。
- [x] 校验源7文件/其他课程包/全局报告不变、旧事件前缀保留；报告结论及限制，归档并提交文档。

## Task 3 首轮真实反馈后的有界修复
- [x] TDD补充固定符号答案格式泄漏阻断，修正否定解释指令的误判但保留正向解释题关键词判定。
- [x] 强化草稿及校订中的虚构具体情境、新符号组合迁移、可执行实验和不凭分类推出强弱规则；冻结契约不改，首轮原文不改。
- [x] 独立审阅修复后，正常重试未发布首步，再做真实质量及页面验收。

最终结果：经完整保留失败样本并逐轮审阅，run-c7a88d143d2e47e3首活动达到冻结分类目标的七维验收标准；新增三阶段核对设计/计划/源码亦独立通过。参考最终进展报告与symbolic-assessment-review计划。后续关系题、历法及真实自适应未验收，不能外推全课程质量。
