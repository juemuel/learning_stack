# Prompt 工作台：后端只读调查

2026-10-09；工作树 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack`，HEAD `0f432042`。调查范围 `apps/learning-studio/src/modules`、`src/server/app.ts`、正式启动脚本。未编辑产品代码、运行数据或配置，未外呼 AI。

## 真实调用清单

源码中共 6 个 `gateway.complete` 调用点，对应 9 个逻辑节点。adaptive 的四个节点通过同一 `request()` 执行，不应只统计该函数为一个提示词。

| 建议节点 ID | 文件与实际调用 | 输入与输出 | 触发／依赖 |
|---|---|---|---|
| contract.generate | syllabus/ai-contract-generator.ts:89 | seed、参考资料、当前 contract、feedback → intent/contract/assumptions/evidence/unresolved | 新课程及设计微调；SyllabusService 已有 schema／gate 失败最多额外一次自纠，不增加次数 |
| learning-design.legacy | syllabus/ai-learning-design-generator.ts:84 | userBrief、references、current LearningDesignContract、feedback → contract 本体 | AiOutlineGenerator 没有 approvedContract 才执行；正式批准设计链通常跳过此兼容节点 |
| syllabus.outline | syllabus/ai-outline-generator.ts:107 | approvedContract 或前节点结果、目标、资料、base outline、feedback → title/description/teachingNorms/versionBlueprints | 已批准 contract 必须深等原样嵌入；有 contract 为一调用，旧兼容路径先 learning-design 再 outline |
| version.oneshot | generation/oneshot-version-generator.ts:114 | blueprint、teachingNorms、learningDesign、previousSummaries → activities/questions/summaryForNextVersion | runtimeMode=version-snapshot，每版一次；服务层执行已有机器质量门 |
| adaptive.plan | adaptive/ai-adaptive-generator.ts:216、request():206 | PlanContext、coverageAllocationCandidates → slots/requiredCoverage | 每版冻结路线，先计划再当前活动；不输出正文或题目 |
| adaptive.draft | 同文件 generateActivity():222 | 原 ActivityContext、plan/slot、history/evidence、remainingLoadBudget、resolvedQuestionFormats、outputRequirements、finalEvidenceBrief → activity/questions/coveredGoals/teachingSummary | 普通与符号课程均执行；只生成当前槽，不生成未来正文 |
| adaptive.editor | 同文件 generateActivity():227 | 原请求及同源 context、draft、局部 draftDiagnostics、共享教学/修复规则 → 同四字段完整 JSON | 每活动必经；局部检查 published=[]、semantic not-run，不能代替最终质量门 |
| adaptive.assessment | 同文件 generateActivity():230 | 从原请求截取 goal/coverage/formats/evidenceState，加 edited → 同四字段 JSON | 仅冻结 courseMode=traditional-symbolic-learning 且 goal/coverage 有分类、编码、关系；正文/coverage/题目 ID、数量、顺序须守恒 |
| learning.answer-judge | learning/answer-judge.ts:77 | prompt、acceptedValues、学习者 answer、languageStyle → verdict/feedback | 非创作主线；传统 short-answer rule 错误且 aiEnhanceFeedback=true 才执行；INVALID_RESPONSE 最多两次。adaptive 必做题保持规则评分，不走此升级路径 |

正常新课程链：contract → 批准 → outline → 激活 → [oneshot 或 adaptive.plan → 当前 adaptive.draft → editor → 可选 assessment]。后续 Activity 携带真实历史摘要和作答证据再走同一活动链。契约批准、大纲激活、质量门、诊断、保存发布和完成版本都是确定性程序节点，不能画成新增 AI 调用。复习本身消费旧来源，未发现额外创作 AI 调用。

## 需要配置化的真实文本

不仅是 `SYSTEM_PROMPT`：

1. Contract／learning-design／outline 的 system 全文，以及 user sections 的标题、首次／微调指令、批准 contract 声明。
2. OneShot 的 system 全文、blueprint/learningDesign/teachingNorms 的说明、先前摘要说明及末尾硬性文字规则。
3. Adaptive 的 plan/draft/editor/assessment system；`TEACHING_STYLE_POLICY`、`FINAL_OUTPUT_CHECKLIST`、符号教学检查清单／修复优先项；`outputRequirements.rules` 数组；`derivedEvidenceBrief().instruction` 的错误／全对分支。
4. Adaptive `PAYLOAD_VOCABULARY` 目前通过截取 OneShot system 的 `Activity =` 与 `结构规则：` 标记共享。改成显式公共片段引用，避免编辑一处标记令另一条链词汇为空／被截错。
5. `syllabus/grounding.ts` 的参考资料隔离标记与包裹说明；资料裁剪、数量/字符预算、label 清洗仍是固定代码。资料内容是数据，不作为模板指令执行。
6. `syllabus-service.ts:172` 的 schema/gate 重试反馈文案，以及 answer-judge 的 system/user labels。重试条件/次数和判题逻辑必须留在代码。

动态身份、冻结数据 JSON、依赖选择、数值运算/评分、strict schema 和 gate 不属于可任意编程模板。提示词里的输出 schema 文本可拆入显式配置片段并展示；真实 Zod schema、允许题型、引用/答案合法性、守恒约束继续由代码强制执行。编辑配置不会让 JSON 输出结构获得新字段。

## 当前装配与正式 4450

`buildServer()` 支持显式注入四种 generator 和 answerJudge；未注入按 .env 创建 `HttpAIGateway`。provider 工厂分别在 outline-provider.ts、version-generator-provider.ts、ai-adaptive-generator.ts、answer-judge.ts。Outline 的旧 learning-design 与 outline 共用同一 gateway。

显式 legacy generator seam 会阻止偷偷从环境装配 adaptive/contract；测试注入 fake 或 null 的隔离纪律必须保留。正式 `scripts/start-cfa-learning.ts` 先校验已有导入，加载指定 env、拒绝 fake，再调用 buildServer，webRoot 当前取 `dist/web`。因此只新增配置/UI 而忘了这条正式入口的 prompt resolver 注入，会出现网页改了提示词而 4450 仍用源码常量。

网关只接收 `system/user/providerThinking`；密钥、域名与模型来自 gateway config。Prompt 工作台不应把 .env、密钥或网络地址做成可插值模板变量。providerThinking 的实际映射只在 api-key provider body 生效，Bearer 分支不会自动开启 thinking，UI 不应虚假宣称已开启。

正式启动会运行恢复器并可能调度未完成活动。验证新 UI 前应确认正在执行的任务／固定配置版本；重启 4450 不能被当成无副作用的读操作，也不能因保存提示词主动生成课程。

## 冻结与证据风险

- Adaptive FrozenJobInput 是 {kind,context,prerequisiteRefs}，`inputHash` 仅对此计算，不含源码 prompt。输入包、计划及 published snapshot 都不可原地改。
- 实际每阶段诊断记录 requestHash（system/user/providerThinking）、rawHash、inputHash、pipelineVersion；目前没有独立 prompt revision。直接热读最新配置会让同一 job 的两阶段或重试用不同文本，虽 inputHash 未变却不再是同提示版本。
- OneShot manifest 有 generatorStrategy、attempt requestHash，但该 requestHash 主要是 API 身份，不等于实际完整 prompt 哈希；普通 contract／outline也缺逐次 request 内容证据。不能拿它们假装有完整 prompt provenance。
- 当前活跃提示配置与旧 job 的默认来源必须有显式兼容策略。不能把新配置加入既有 input.json 导致 SHA 不符；也不能把历史快照标记成使用新 prompt。

建议每个新创作操作／job 分配时固定一个不可变 prompt bundle（节点配置和共享片段的完整版本与 SHA）；同一操作内所有节点、已有自动重试共享这份快照。异步 job 用独立不可变绑定文件保存 promptRevisionId/bundleHash，不改变旧 FrozenJobInput、旧 inputHash、课程或 manifest。旧 job 没有 binding 的处理须在设计中写明：保留当前默认兼容配置并首次绑定，或明确仅新 job 使用新配置；不能静默读取当前最新版。每次执行记录 promptRevision 和真实 requestHash；找不到已绑定版本时 failclosed，不能改用默认版本。

## 小范围可实现架构

- 仓库新增默认配置目录：每个逻辑 AI 节点一个 JSON 文件，shared fragments 独立文件。节点 ID、调用条件、输入输出契约、边和次数是固定 registry 元数据；node UI 可改提示文本而非任意重排生产链。
- 服务端 `PromptResolver` 只支持白名单占位符/片段引用；无 eval、脚本、动态 URL、路径遍历或环境变量读取。普通 user sections 依代码确定条件、再由文件文本渲染；adaptive 动态对象仍用真实 JSON.stringify，不手拼 JSON。所有真正发出的请求与网页预览复用同一个 resolver。
- `PromptConfigStore` 在 runtimeRoot 下保存可编辑草稿、不可变 revision 和原子 active pointer；版本冲突使用 expectedRevision，避免多个网页互盖。默认配置与持久修改不能只有内存状态。保存只保存配置，不执行 AI、不改课程历史。
- generator 按当前节点 ID 取配置；从一次生成操作快照中渲染所有阶段。buildServer 与正式启动默认装配接同一 store/resolver；显式测试 generator/null seam仍优先，不引入隐藏外呼。
- 节点化页面展示上述真实分支、确定性节点、每节点配置来源/版本、可编辑文本、解析后的最终 system/user、允许的变量与输出边界。离线预览即能判断修改是否真的进入实际请求。后续用户主动真实试跑走现有链并保存 raw/校验结果，不给保存按钮附加外呼。
- 验收用离线网关捕获确认全部 9 节点的配置实际生效，条件节点与次数不变、冻结版本跨 await/重试不变、坏配置/未知片段受控失败、配置重启持久、无密钥曝光。最终在用户授权范围做真实隔离采样，不手改失败样本或正式完成记录。

以上是建议而非已实现。node 分拆/schema guard可编辑边界、旧 job binding兼容策略、是否将 answer-judge 作为仅独立面板须由设计审阅收口。

## 默认配置部署与建议 API（补充给 root）

现有 package.json：build = build:web + `tsc -p tsconfig.server.json`；start = `node dist/server/server/main.js`。server tsconfig rootDir=src、outDir=dist/server、NodeNext，目前未启用 resolveJsonModule。正式 4450 另外通过 tsx 启动源码。

优选默认配置路径 `src/modules/prompts/defaults/`，9 个节点 JSON + 显式共享片段 JSON；由 defaults.ts 明确 `import ... with { type: 'json' }`，server tsconfig 启用 resolveJsonModule。这样 imported JSON 作为编译资产进入同构 dist/server 路径；tsx 与编译入口使用相同相对 import，不依赖当前 cwd。需实际构建确认输出包含全部 imported JSON，并从与项目不同的 cwd 执行编译产物的 default compiler 预览检查。若采用 fs/import.meta.url 读取未 import 文件，则必须额外 build copy 资产，现有 tsc 不会复制它们，不能遗漏。

原完整 system 常量导出可为了既有测试兼容而改为由 default resolver 的节点文件组合得到，不能再留第二份人类提示文本硬编码。生产 generator 接注入 resolver，网页预览调用生产同一 compiler；Node ID/条件/固定schema元数据只读。

建议最小 HTTP 面：

| 接口 | 行为 |
|---|---|
| GET /api/prompt-workbench | 固定 registry、默认 bundle、working revision、active revision；不返回 env/密钥 |
| PUT /api/prompt-workbench/working | expectedWorkingRevision + 完整 bundle，校验所有节点/片段/占位符并原子保存；0 AI 调用 |
| POST /api/prompt-workbench/activate | expectedWorkingRevision、expectedActiveRevision；创建不可变 content-hash bundle revision并改 active pointer；0 AI 调用 |
| POST /api/prompt-workbench/preview | nodeId、working/active 来源、示例或 custom JSON context → 精确 system/user/providerThinking + node/bundle/request hash；0 AI 调用 |
| POST /api/prompt-workbench/trials | 明确 nodeId、来源版本、输入 → 隔离单节点真实调用；保存原请求/响应、耗时、模型、hash与真实局部校验，不创建正式课程／学习事实 |

试跑 editor/assessment 输入的 draft/edited 若来自示例，页面与日志应明确标为示例依赖，不能把 selected-node 的一次调用称完整两阶段生产验收。实际 selected node 始终只一次网关调用，不无意触发 Outline 的 legacy learning-design、AnswerJudge retry或整条 Adaptive generator。后续如做 Activity 完整链试跑，明确另一个动作，正常仍2／条件3次。

Root 当前拟定每次 generate/judge 入口固定 bundle snapshot，同一方法内多调用不读新 active；后续动态生成 Activity 可以读新 active。此选择不同于上述更严格的 job 分配级绑定建议，设计应明确实际冻结范围。特别是 Contract 的已有外层自纠会再次调用 generator.generate：若需要两次尝试同 bundle，就在外层操作开始 capture，并明确传给重试；否则逐尝试分别记录版本，不能宣称跨重试冻结。新 bundle hash 独立于旧 inputHash留存，旧 published 快照与冻结输入不改。
