# 符号课程检查题独立核对 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 对传统符号课程增加守恒正文的真实 AI 检查题核对，解决已观察的关系答案提示问题。

**Architecture:** 冻结原请求决定是否三阶段，最终生成仍返回既有 GeneratedActivity 并进行封闭结构与正文/题目身份深等检查。独立原文留证；现有发布校验与归一化继续执行。

**Tech Stack:** TypeScript、Node util.isDeepStrictEqual、Vitest，现有 AI gateway，无依赖新增。

**Spec:** ../specs/2026-10-09-symbolic-assessment-review-design.md（子代理独立 PASS）

**Plan review:** 2026-10-09 metaphysics_import_design 独立 PASS；Task 1 已交实现子代理，结束后再次独立源代码审阅。

## Global Constraints

- 只触发冻结 courseMode=traditional-symbolic-learning 且 slot.goal/requiredCoverage 含分类、编码或关系；普通课程两次外呼。
- activity、coveredGoals 深等；questions ID 数量与顺序不变；仅 questions 内容和 teachingSummary 可改。
- 第三阶段失败不回退；未批准快照不可修改；不替用户作答。
- metadata v1 draft/final 兼容，v2 draft/editor/final，最终归一化留证，不冒称字节相同。

## Review Focus

- await 期间调用方改变 courseMode/slot 不改变冻结阶段和目标（Task 1 测试）。
- 键顺序不同允许，正文、绑定、coverage、题目ID/count/order及额外字段变化拒绝（Task 1 参数测试）。
- 第三阶段 malformed/transport failure 不返回 editor（Task 1 测试）。
- v1 editor 非法、v2三个stem独立且不能覆盖，缺失最终raw不能归一化（Task 1 store 测试）。
- 真题提前告诉待选关系不能因JSON正确被验收；全规则同时含生克不自动误判（Task 2 语义审阅）。

### Task 1: 实现三阶段守恒生成与留证

**Files:** Modify apps/learning-studio/src/modules/adaptive/{adaptive-generator,ai-adaptive-generator,adaptive-store}.ts；Create tests/adaptive/adaptive-assessment-review.test.ts；Modify tests/adaptive/adaptive-store.test.ts。

**Interfaces:** 保持 generateActivity(context): Promise<GeneratedActivity>。导出 buildActivityAssessmentReviewRequest(originalRequest: AIGatewayRequest, edited: unknown): AIGatewayRequest；输入由 originalRequest.user 解析，输出必要冻结字段与完整 edited。内部正文/coverage/题目身份严格守恒；metadata 扩展v2联合类型和受限存储路径。

- [x] 编写失败测试：符号分类三调用，普通numeric及同domain不相关goal两调用；冻结途中修改不影响；最终仅合法题目内容变化可接受，根额外字段/body/binding/coverage/IDs/order/count/missingquestions/thirdJSON/transport失败拒绝；短请求无 originalRequest 巨大重复；最终normalization仅一次。
- [x] 执行 pnpm exec vitest run tests/adaptive/adaptive-assessment-review.test.ts tests/adaptive/adaptive-store.test.ts --maxWorkers=1 --no-file-parallelism，保存真实红灯日志；独立审阅追加无效ID同值反例红灯及修复。
- [x] 实现最小生产改动：冻结snapshot触发；v2三个phase留证；editor不归一化；final完整四字段、守恒后沿用normalize；直接深等对象而非序列化键序；独立题面核对prompt保留正确信息并明确不泄漏。
- [x] 执行 focused 与 tests/adaptive、pnpm typecheck、pnpm build，保存通过日志；独立子代理源代码审阅修复；提交代码50ab97f9。最新284自适应测试、1003全套通过/5跳过；类型、构建exit0，source-review-assessment-stage.md PASS。

### Task 2: 真实样本与浏览器验收

**Files:** D docs/superpowers/progress/metaphysics-course-integration/archive-unused-quality-run.ps1 与证据、主进展文档；此plan。

**Interfaces:** 延用精确unused归档脚本，仅allowlist加入run-bed39c17721b468f；正常服务startup创建新run，真实gateway两/三阶段metadata。

- [x] 当前sample原文留证；停已核实4450进程，执行完全unused guards及SHA preflight，然后整目录归档，无覆盖；保存audit；run3完整10文件SHA移动前后相同。
- [x] 使用已配置真实gateway和进程timeout360000启动4450；等待实际plan/activity终态；失败诊断留证，必要修复后仅合法retry/unused整run归档，不伪造成功。
- [x] 交独立reviewer按原七维rubric对原HTML结构/真实最终payload审阅；leadingQ2不得PASS，正文等值不替代语义审阅。
- [x] 实际桌面/窄屏检查表格、检测区、无横溢出、原课程/12版本/v1历史链接；不代答，检查0学习attempts。
- [x] readonly import replay、7原文件/56历史runtime文件/events原prefix核对；finalraw经明确normalization与published深等；保存源SHA/测试范围/证据并更新验收文档。
- [x] 正式验收只涵盖首个v2 Activity；其余按用户实际作答继续逐Activity，不称全十二版本达标。文档镜像到实施worktree后提交，保留原始证据字节。

## 当前外呼阻断

2026-10-09 source50ab97f9启动请求两次被automatic approval review拒绝。第二次已提交只读核验：实际context无答题/历史能力证据/个人出生地址户型资料，仅课程标题目标、规则与旧教学材料；拒绝仍要求对具体目的地note3-prev-api.askdiandian.com（dots3-note-prev）的明确用户授权。未绕过，未执行启动或真实新请求。授权问题已发出，回答到达前不推进外呼；4450当前停止，三个失败run原文完整保留。只读import replay与最终7/56文件及事件prefix核对仍PASS。

后续用户明确回复“授权”；同一启动命令经审批后成功，4450恢复。run-c7a88d143d2e47e3正常创建，真实plan开始生成。以上保留为历史阻断记录，当前不再等待授权。

## 最终验收

Task 2 已完成：本次plan+draft/editor/final实际4次请求，首活动正常发布；独立实际内容和UI七维全2，25项来源一致性审计通过，无归一化、无代答。当前首槽仅十干顺序与双维分类，没有关系Q2，故不能以本次PASS证明旧leading关系题已实际修复。仍只验收首Activity，余四步和真实用户自适应未验证。原7文件/56历史runtime文件及events旧prefix保持，只读复放PASS；4450保持真实运行。
