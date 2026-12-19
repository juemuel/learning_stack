# 普通用户课程试跑 Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 普通用户一句话即可运行课程设计到首个活动定稿并验收真实过程。

**Architecture:** UI 将用户自然语言映射为现有 course-contract 起始上下文，调用已有流程服务，不增加后端协议或 AI 节点。保留高级输入及既有冻结、幂等和历史回看。

**Tech Stack:** React/TypeScript，Vitest，已有 Fastify 流程服务及真实 AI 提供方。

**Spec:** docs/superpowers/specs/2026-10-11-prompt-workbench-user-course.md（D:/proj/learning_stack）

## Global Constraints

- 产品代码仅在 C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack 修改。
- 不新增依赖，不改变生产提示词和正式课程，不以夹具代替真实生成。
- 不自动发布试跑；明确首个活动范围。

## Review Focus

- 空白输入不会 POST；普通非技术中文需求能原样进入现有 seed。
- 切换课程设计以外起点，简单文本不能被错当完整上下文。
- 改需求后旧预览失效，冻结历史记录仍准确。
- 提交未知重试必须携带原 key 与原冻结输入。
- 真实运行失败不能伪装成功，最终教材必须来自持久化 AI/定稿记录。

## Tasks

- [x] 1. 独立审阅规格和计划，解决阻塞问题。
- [x] 2. 修改 PromptFlowRunPanel.tsx（必要时抽出纯输入 helper 和样式）；先用 tests/web/prompt-flow-run-panel.test.tsx 等验证需求的失败测试，再最小实现；运行相关回归、typecheck、build:web。
- [x] 3. 独立审阅源码；确认无活跃生成后更新并重启 4450，保留旧静态资源。
- [x] 4. 浏览器第一轮真实运行：“我想从零学会做清晰的工作汇报，请循序渐进地教我。”记录节点流转、实际输入输出、教材及体验问题。
- [x] 5. 对实际问题作有界修复，审阅/验证/发布后，以同一句需求执行第二轮真实运行。结构成功后的独立内容审阅发现问题，另保留第三轮真实失败及从原编辑输入续跑的修复记录。
- [x] 6. 生成中文可读验收材料、节点结果表及两轮可回看链接，保留截图，提交已审阅产品修改。最新编辑续跑结构成功，但独立教学内容审阅 NOTPASS；交付明确保留该结论，不声明质量达标或正式发布。

### 实际交付范围

13个真实流程（9个从课程需求开始、4个从真实编辑输入续跑），32次AI调用；两次完整结构成功和最新编辑结构成功均留存。课程设计/大纲/路线与首个Activity已可回看，未生成整课所有教材。7个失败流程和3个内容未通过的中间编辑候选原样保留。报告、完整教材、最终审阅见 docs/superpowers/progress/prompt-workbench-user-course。

本地产品提交 e258047c、e9245a18，未推送/合并；正式 accepted 提示词及原课程/原学习文件未改。最终实验草稿92d886仍未启用。教学内容唯一性、反馈泄题、虚构标记及迁移场景仍需后续处理，此实施计划完成的是实跑验证与有界界面优化，不是宣称教学质量已经验收通过。

### Task 5 展示修订

**Files:** PromptReadableValue.tsx、PromptFlowStepDetails.tsx、PromptFlowRunPanel.tsx、PromptWorkbenchPage.tsx、styles.css；如需教材展示可抽出小型组件。相关 tests/web 文件和有必要的新展示测试。

- [x] 独立审阅U2–U5修订范围；待首轮真实流程终止后才修改源码。
- [x] 有意义RED：真实嵌套内容/长文可展开、不凭空添加教材；步骤切换流程总耗时不重置，读取中断；错误定位真实步骤；working未启用草稿来源准确。
- [x] 最小展示实现；已有冻结、预览、幂等、原文/身份及配置保护不变。
- [x] 对受影响范围回归、typecheck、隔离build:web，停写hash后独立源码审阅。
- [x] 当前生成均结束后发布重启4450；浏览器回看已完成/失败记录及真实第二轮；1280像素桌面未发现横向溢出，侧栏键盘调整宽度通过。移动尺寸未实测，不声明通过。


