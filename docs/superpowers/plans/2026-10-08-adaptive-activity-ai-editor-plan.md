# 逐 Activity 真实 AI 编辑 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 每个真实 Activity 先生成草稿，再由真实 AI 核对并修订一次，以固定原 HTML 标准完成双路线验收。

**Architecture:** 私有阶段诊断先支持 draft 与最终响应不可覆盖保存；AIAdaptiveGenerator 使用同一 gateway 做最多两次 Activity 请求，规划一次。只有编辑结果进入原严格解析、缺省元数据编译、质量门及不可变发布；独立审阅不由编辑自评替代。

**Tech Stack:** Node >=24.9 <25；TypeScript 7、Fastify、Zod、Vitest；无新增依赖。

**Spec:** [已审设计](../specs/2026-10-08-adaptive-activity-ai-editor-design.md)。该设计与本计划均已由 review_final 独立审阅通过，无 must-fix（2026-10-08），按用户授权自主实施。

## Global Constraints

- 配置真实 AI 的生产 AIAdaptiveGenerator.generateActivity 每次最多两次模型请求；规划仍一次，无自动循环或草稿降级。
- 编辑只改未发布草稿，冻结 slot 身份/目标/范围不变；已发布题目、答案、快照不可变。
- 原文先保存再严格解析；草稿坏 JSON 不捞内层对象、不自动编辑；仅最终响应执行已批准缺省 false 编译。
- 每阶段 raw 与 metadata 使用 wx 不可覆盖，1 MiB/UTF-8 截断后失败边界保留；审计失败不发布。
- 冻结 inputHash、完整 system/user requestHash 和 rawHash 分开；不输出凭据/请求头、不写原课程 data/。
- 编辑不是独立通过证书，semantic:not-run 保持诚实；固定七维全部至少2且无硬阻断，实际宽窄屏验收后才达标。

## Review Focus

- 两个并发 job 的阶段回调各自绑定 job/attempt，不能串档或覆盖。
- 只剩孤儿 metadata 的同名路径必须失败，不可默默覆盖；不完整审计禁止后续请求。
- 编辑返回错误身份、非法判题升级字段或非法 JSON，仍由原门拒收，不发布草稿。
- 模型在第一个阶段失败时不发第二请求；第二阶段失败时不发第三请求。
- 180秒独立阶段超时可累计，采样等待必须覆盖规划+草稿+编辑，不能以旧300秒过早中断。

## Task 1：阶段诊断与透传

**Files:** `apps/learning-studio/src/modules/adaptive/{adaptive-generator.ts,adaptive-generation-service.ts,adaptive-store.ts}`；测试 `tests/adaptive/{adaptive-store.test.ts,adaptive-generation.test.ts}`。

**Interfaces:** 在 adaptive-generator.ts 导出 `AdaptiveRawCaptureMetadata`：`phase: "draft" | "final"; requestHash: string; pipelineVersion: "adaptive-ai-editor-v1"`。withCaptureRaw 回调改为 `(text: string, metadata?: AdaptiveRawCaptureMetadata) => Promise<void>`，旧单参数实现兼容。Store.captureRaw 新增可选第四参数为该 metadata 与 `{inputHash:string}` 的交集；无 metadata 保持旧路径。Service 从 job.inputHash 注入绑定并透传。

- [x] 写失败测试：同 job/attempt draft→final分别存 `1.draft.txt/.json` 与 `1.txt/.json`，原文相等，metadata requestHash与inputHash不同、rawHash可复算；重复 phase与孤儿metadata抛错且原文件不变；非法phase/hash拒绝；超限UTF-8保留完整前缀并失败。
- [x] 写失败测试：两个同时执行的 job 回调透传各自阶段及其 inputHash；失败重试 attempt2 保留 attempt1；capture失败禁止返回候选/发布。检查既有最终 normalization 审计只依赖 `attempt.txt`、不与draft混淆。
- [x] 运行 `pnpm test -- tests/adaptive/adaptive-store.test.ts tests/adaptive/adaptive-generation.test.ts --maxWorkers=4` 确认新断言先失败。
- [x] 实施封闭阶段验证及 rawHash 元数据，不把任意字符串拼路径；raw及metadata都wx，任何失败向上传播。保留原无metadata兼容行为与原字段编译规则。
- [x] 同命令及 `pnpm typecheck`、git diff --check通过后提交。交 review_final 定向审阅，通过再进入Task2。

## Task 2：真实 AI 编辑与逐阶段记账

**Files:** `src/modules/adaptive/ai-adaptive-generator.ts`；测试 `tests/adaptive/{adaptive-provider.test.ts,adaptive-normalization.test.ts,real-quality-driver.test.ts}`；脚本 `scripts/adaptive-real-quality.ts` 与其无外呼副作用的 `scripts/adaptive-real-quality-inputs.ts` helper。

**Interfaces:** `buildActivityEditorRequest(context:ActivityContext, draft:unknown, originalRequest:AIGatewayRequest):AIGatewayRequest`，导出 `ACTIVITY_EDITOR_SYSTEM_PROMPT`。生成器使用Task1 capture metadata；requestHash使用完整 `JSON.stringify(request)` 的SHA-256，pipelineVersion固定 `adaptive-ai-editor-v1`。编辑请求复用原约束与冻结上下文，草稿作为数据；全部输出仍为 GeneratedActivity JSON。

- [x] 写失败测试：PLAN gateway只调用1次；Activity draft/editor各1次且两个capture先于各自parse；editor收到原context/evidence/固定身份及真实草稿，不接入未来Activity；返回结果为最终模型payload而非草稿。
- [x] 写失败测试：draft非法JSON或capture失败→仅1次调用；editor网络失败/非法JSON/保存失败→总计2次且拒绝，无草稿fallback/第3调用；两个并发generator副本不共享phase sink。
- [x] 写失败测试：只最终缺省aiEnhanceFeedback补false并有审计，draft不normalize；explicit true/null及错slot/coverage仍走既有失败门。若旧gateway fixture只有1个响应，补独立editor响应，不删除原验证意图；normalization fixture保存回调必须透传stage metadata与正确inputHash，不把双raw存同路径。
- [x] 运行 provider与driver测试确认RED，再实施最多两请求的编辑流程。编辑清单核对全部等号/期次/比较条件/唯一真命题/冻结实际覆盖/题目隔离/真实证据承接/公式载体；不写固定CFA答案，不新增全局semantic passed。
- [x] driver依导出的system prompt区分plan/draft/editor并逐次留calls与原文；bootstrap等待预算为 `3 * timeoutMs + 30_000`，后继为 `2 * timeoutMs + 30_000`，测试覆盖各阶段耗时组合。单请求超时不变，仍无无限循环。
- [x] 聚焦测试、typecheck、三个实验脚本strict TypeScript、diffcheck通过后提交。交 review_final 定向代码/设计一致性审阅，通过才启动新真实采样。

## Task 3：真实对照直到验收

**Files:** 原质量目录下新一轮、progress、audit-summary、独立教学评审、最终comparison及acceptance文档。使用现有 real-quality/ viewer脚本。

- [x] 全新目录固定代码与请求版本、逐请求计账；直接答对iteration-7已通过并保留，错后对受控新目录迭代至18通过。不覆盖失败原文、不把草稿当发布教材。该跨轮保留方案已由review_final明确批准；分别记录SHA与真实计划，不作同版本因果A/B主张。
- [x] HTTP错/对判定先保存再核验，后继携带实际题干与答案语义。独立review_final逐题复算、核实冻结覆盖/错后对映射；内容维通过后进行页面验收，维7在实际UI验证后定分，18最终七维各2且无硬阻断。全部失败据原文定位修复后受控新轮采样，不盲重跑。
- [x] 父一次最终 `pnpm test -- --maxWorkers=2`、顺序typecheck、build、diffcheck，记录代码SHA。实际机器资源与文件IO争用下限制并发，经review_final明确批准执行修正；全部文件、断言、每case deadline及skip集不变，不冒称原4worker命令通过。179a54a4生产构建的全null viewer已读取通过的真实runtime；后续仅测试代码改变时保留生产字节与reader来源，不伪改采样SHA。
- [x] 父在179a54a4实际构建、全provider禁用的4447直接路线/4433错后对路线验收桌面1280与390px：公式/参数表/题目可读可操作、真实错答216再对216.32反馈、旧Activity回看、无整体横向溢出；截图及实际DOM证据留存，独立维7审阅Yes。新端口和真实样本URL作为交付。
- [x] 汇总全部真实请求/返回/超时、draft/editor分别数、规范化diff及所有失败历史；最终文档明确仅原HTML已展开两步达到基准，无跨学科普遍保证。文档提交在隔离branch，原主分支/数据不合并覆盖。

父自审：设计所有要求分别由Task1审计边界、Task2真实流程、Task3独立质量/UI验证承接；五个Review Focus已有对应失败测试。阶段类型与路径一致，无额外重试器、semantic修改器或配置开关。



## Task 2A：仅编辑阶段的内部推理参数实验

设计补充和本小计划均先经review_final正式审阅Yes后实施，940e260d代码门Yes。不是声明接口支持或语义改善；实际配置分支纠正见下。

- [x] 用实际HttpAIGateway请求body写RED：原api-key未指定false；显式providerThinking:true映射true；Bearer不多发提供方字段。只增加内部可选boolean，不改其他生成器默认。
- [x] 生产三阶段集成RED：PLAN/draft不opt-in，editor独有true；raw保存/strictparse/不fallback/最多2Activity请求保持；完整requestHash随flag变化并匹配实际阶段请求。
- [x] 实施最小内部请求透传，无新公共schema、第三call、reasoning正文替代或think剥离。88聚焦测试、typecheck、三个脚本strict、diffcheck通过，提交并交独立代码门Yes。
- [x] 门通过后18新目录受控wrong-only真实采样，预算/模型/endpoint保持；5请求/5原文，逐数学、经济含义、题互泄、选项真值、覆盖、实际错答衔接独立通过。安全配置核查确认真实Bearer未映射flag，因此本轮不是有效的推理开启实验；撤回此前12k实际上限与已启推理判断，不以flag/hash作语义证明，也不据质量通过追加未经证实的提供方参数。
- [x] 最终完整回归、构建与真实宽窄屏、答题/回看通过后，汇总真实账及边界；在隔离分支交付，原项目数据不覆盖。


最终工程结果（2026-10-09）：6c065295完整892通过、5原有跳过，106文件通过、1跳过，191.16秒；顺序typecheck/build退出0。最终质量与调用账目见comparison-and-acceptance及final-engineering-verification。仅隔离分支归档交付，不合并或覆盖原项目数据。
